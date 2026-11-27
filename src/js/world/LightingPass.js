// ============================================
// LightingPass - HoverAttack2026 動的ライティング＆大気光筋（HD-2D）
// ============================================
//
// 物理・当たり判定・RNG には一切触れない純粋な描画レイヤー。
// 1. drawAtmosphere(): 遠景の直上にボリューメトリック光筋（ゴッドレイ）と視差ダストを描く。
// 2. drawBloom(): 機体・弾・爆発・コア・バリア・炎などの発光体を、事前キャッシュした
//    ラジアルライトスプライトの加算合成（'lighter'）で照らし出す。
//    ctx.shadowBlur を大量に呼ばずに済むため 60fps を軽く保てる。

import { isInView } from '../utils/viewCull.js';
import { VIEW_CULL_MARGIN } from '../utils/Constants.js';

const LIGHT_SPRITE_SIZE = 96;

/** 一時オブジェクトを作らず点 (x, y) の画面内判定を行う（弾・火元ループの GC 削減） */
function pointInView(x, y, margin, cam, cv) {
    return x + margin >= cam.x
        && x - margin <= cam.x + cv.width
        && y + margin >= cam.y
        && y - margin <= cam.y + cv.height;
}

/** 色ごとのソフトライト用オフスクリーンキャッシュ（ブラウザ環境のみ作成） */
const lightCache = new Map();

function canUseOffscreenCanvas() {
    return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function getLightSprite(rgb) {
    if (!canUseOffscreenCanvas()) return null;
    let sprite = lightCache.get(rgb);
    if (sprite) return sprite;

    const cv = document.createElement('canvas');
    cv.width = LIGHT_SPRITE_SIZE;
    cv.height = LIGHT_SPRITE_SIZE;
    const g = cv.getContext('2d');
    const half = LIGHT_SPRITE_SIZE / 2;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, `rgba(${rgb}, 0.95)`);
    grad.addColorStop(0.22, `rgba(${rgb}, 0.52)`);
    grad.addColorStop(0.55, `rgba(${rgb}, 0.16)`);
    grad.addColorStop(1.0, `rgba(${rgb}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, LIGHT_SPRITE_SIZE, LIGHT_SPRITE_SIZE);

    lightCache.set(rgb, cv);
    return cv;
}

/** ワールド座標 (x, y) に半径 radius のソフト加算ライトを1つ描く */
function stampLight(ctx, x, y, radius, rgb, alpha) {
    if (alpha <= 0.01 || radius <= 0) return;
    const sprite = getLightSprite(rgb);
    if (sprite) {
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
        return;
    }
    // Node テスト環境（fake-ctx）などオフスクリーン canvas が無い場合の軽量フォールバック
    ctx.globalAlpha = Math.min(1, alpha * 0.35);
    ctx.fillStyle = `rgb(${rgb})`;
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.5, 0, Math.PI * 2);
    ctx.fill();
}

/** 決定的な簡易ハッシュ（0..1）。大気ダストの配置に使い Math.random を消費しない */
function hash01(n) {
    let h = Math.imul(n | 0, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((h ^ (h >>> 13)) >>> 0) / 0xFFFFFFFF;
}

/** 面ごとの大気ライト（中景パララックス・ゴッドレイ・浮遊ダスト）の配色（視認性保護のため控えめアルファ） */
const ATMOSPHERE_PRESETS = {
    cave:      { ray: '175, 145, 110', dust: '220, 185, 135', fog: '38, 22, 14',   pillar: 'rgba(14, 9, 6, 0.36)',   rim: 'rgba(195, 140, 88, 0.12)',  rayAlpha: 0.048, count: 30 },
    cave_mine: { ray: '190, 145, 95',  dust: '225, 180, 125', fog: '42, 22, 12',   pillar: 'rgba(16, 9, 5, 0.38)',   rim: 'rgba(205, 140, 80, 0.13)',  rayAlpha: 0.050, count: 30 },
    cave_orb:  { ray: '175, 115, 220', dust: '210, 155, 235', fog: '44, 18, 24',   pillar: 'rgba(18, 9, 14, 0.40)',  rim: 'rgba(175, 115, 235, 0.14)', rayAlpha: 0.048, count: 32 },
    cave_town: { ray: '225, 185, 105', dust: '235, 200, 130', fog: '48, 34, 12',   pillar: 'rgba(20, 14, 6, 0.36)',  rim: 'rgba(225, 178, 92, 0.13)',  rayAlpha: 0.052, count: 30 },
    wet:       { ray: '65, 220, 225',  dust: '115, 240, 245', fog: '10, 56, 74',   pillar: 'rgba(5, 20, 30, 0.38)',  rim: 'rgba(70, 230, 225, 0.15)',  rayAlpha: 0.060, count: 36 },
    snow:      { ray: '175, 228, 255', dust: '230, 245, 255', fog: '36, 68, 108',  pillar: 'rgba(10, 24, 42, 0.32)', rim: 'rgba(190, 235, 255, 0.18)', rayAlpha: 0.058, count: 40 },
    fog:       { ray: '175, 190, 212', dust: '225, 185, 130', fog: '48, 56, 72',   pillar: 'rgba(16, 20, 28, 0.40)', rim: 'rgba(225, 170, 105, 0.12)', rayAlpha: 0.052, count: 32 },
    machine:   { ray: '95, 175, 245',  dust: '140, 210, 250', fog: '14, 30, 62',   pillar: 'rgba(8, 14, 24, 0.42)',  rim: 'rgba(68, 195, 245, 0.16)',  rayAlpha: 0.048, count: 28 },
};

export class LightingPass {
    /**
     * 遠景の直上・地形の奥に描く中景パララックス構造物・大気フォグ帯・ボリューメトリック光筋・浮遊ダスト。
     * カメラ空間の座標 (camX, camY) がすでに translate(-camX, -camY) されている前提で呼ぶ。
     */
    drawAtmosphere(ctx, camX, camY, width, height, backdropKind = 'cave', nowMs = Date.now()) {
        const preset = ATMOSPHERE_PRESETS[backdropKind] || ATMOSPHERE_PRESETS.cave;
        const t = nowMs * 0.001;

        ctx.save();

        // 0) 中景パララックスシルエット（視差 0.42: 遠景0.25と地形1.0の中間で奥行きを作る）
        this._drawMidgroundParallax(ctx, camX, camY, width, height, backdropKind, preset, t);

        // 0.5) ゆっくり漂う水平大気フォグ帯（深度感）
        if (typeof ctx.createLinearGradient === 'function') {
            const bandY = camY + height * 0.58 + Math.sin(t * 0.35) * 18;
            const fogGrad = ctx.createLinearGradient(camX, bandY - 120, camX, camY + height);
            fogGrad.addColorStop(0, `rgba(${preset.fog}, 0)`);
            fogGrad.addColorStop(0.55, `rgba(${preset.fog}, 0.18)`);
            fogGrad.addColorStop(1, `rgba(${preset.fog}, 0.04)`);
            ctx.fillStyle = fogGrad;
            ctx.fillRect(camX, bandY - 120, width, height - (bandY - camY) + 140);
        }

        ctx.globalCompositeOperation = 'lighter';

        // 1) 斜めに差し込むボリューメトリック光筋（視差 0.32）
        const raySpacing = 320;
        const parallaxX = camX * 0.32;
        const firstIdx = Math.floor((parallaxX - 240) / raySpacing);
        const lastIdx = Math.ceil((parallaxX + width + 240) / raySpacing);

        for (let i = firstIdx; i <= lastIdx; i++) {
            const h1 = hash01(i * 97 + 13);
            if (h1 < 0.30) continue;
            const h2 = hash01(i * 193 + 7);
            const topX = camX + (i * raySpacing - parallaxX) + h2 * 120;
            const topY = camY - 20;
            const beamW = 80 + h1 * 120;
            const slant = 165 + h2 * 125;
            const pulse = 0.72 + 0.28 * Math.sin(t * (0.45 + h2 * 0.35) + i * 1.7);
            const alpha = preset.rayAlpha * pulse;

            const grad = ctx.createLinearGradient(topX, topY, topX + slant * 0.6, camY + height * 0.94);
            grad.addColorStop(0, `rgba(${preset.ray}, ${alpha})`);
            grad.addColorStop(0.55, `rgba(${preset.ray}, ${alpha * 0.45})`);
            grad.addColorStop(1, `rgba(${preset.ray}, 0)`);

            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(topX, topY);
            ctx.lineTo(topX + beamW, topY);
            ctx.lineTo(topX + beamW + slant, camY + height);
            ctx.lineTo(topX + slant * 0.65, camY + height);
            ctx.closePath();
            ctx.fill();
        }

        // 2) 視差つき浮遊ダスト（2層：遠景0.42x / 中景0.76x、弾と誤認しない繊細サイズ＆控えめ透明度）
        // 極小ドット（直径 2〜4px）なので arc パス生成ではなく fillRect で描画負荷を抑える
        for (let i = 0; i < preset.count; i++) {
            const layer = (i % 2 === 0) ? 0.42 : 0.76;
            const hA = hash01(i * 31 + 1);
            const hB = hash01(i * 67 + 3);
            const hC = hash01(i * 131 + 9);
            const driftX = t * (7 + hC * 13) * (i % 3 === 0 ? -1 : 1);
            const driftY = Math.sin(t * (0.6 + hA) + i) * 12 + t * (3.5 + hB * 6);

            const sx = (((hA * width - camX * layer + driftX) % width) + width) % width;
            const sy = (((hB * height - camY * layer + driftY) % height) + height) % height;
            const r = (layer > 0.6 ? 1.35 : 0.85) + hC * 0.75;
            const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * (1.2 + hB * 1.8) + i * 2.3));

            ctx.fillStyle = `rgba(${preset.dust}, ${(0.08 + layer * 0.14) * twinkle})`;
            ctx.fillRect(camX + sx - r, camY + sy - r, r * 2, r * 2);
        }

        ctx.restore();
    }

    /** 中景パララックス（視差0.42）の巨大岩柱／氷結晶柱／工業鉄骨／要塞リブ構造 */
    _drawMidgroundParallax(ctx, camX, camY, width, height, backdropKind, preset, t) {
        const spacing = 420;
        const px = camX * 0.42;
        const py = camY * 0.18;
        const firstIdx = Math.floor((px - 180) / spacing);
        const lastIdx = Math.ceil((px + width + 180) / spacing);

        for (let i = firstIdx; i <= lastIdx; i++) {
            const h1 = hash01(i * 53 + 29);
            if (h1 < 0.28) continue;
            const h2 = hash01(i * 109 + 17);
            const x = camX + (i * spacing - px) + h2 * 140;
            const colW = 34 + h1 * 48;

            if (backdropKind === 'machine') {
                // 要塞リブ柱＋点滅ビーコン
                ctx.fillStyle = preset.pillar;
                ctx.fillRect(x, camY - 20, colW, height + 40);
                ctx.fillStyle = preset.rim;
                ctx.fillRect(x, camY - 20, 2, height + 40);
                // 水平エネルギーダクト＆点滅LED
                const ductY = camY + (((h2 * 380 - py) % height) + height) % height;
                ctx.fillStyle = 'rgba(20, 32, 52, 0.55)';
                ctx.fillRect(x - 10, ductY, colW + 20, 12);
                const pulse = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.2 + i));
                ctx.fillStyle = `rgba(56, 210, 255, ${0.42 * pulse})`;
                ctx.fillRect(x + colW * 0.5 - 3, ductY + 4, 6, 4);
            } else if (backdropKind === 'fog') {
                // 工場の鉄骨柱と斜め桁
                ctx.fillStyle = preset.pillar;
                ctx.fillRect(x, camY - 20, 14, height + 40);
                ctx.fillRect(x + colW, camY - 20, 14, height + 40);
                ctx.strokeStyle = preset.pillar;
                ctx.lineWidth = 3;
                ctx.beginPath();
                const braceStart = camY - ((py % 90) + 90) % 90;
                for (let y = braceStart; y < camY + height + 90; y += 90) {
                    ctx.moveTo(x + 12, y); ctx.lineTo(x + colW + 2, y + 70);
                    ctx.moveTo(x + colW + 2, y); ctx.lineTo(x + 12, y + 70);
                }
                ctx.stroke();
                ctx.fillStyle = preset.rim;
                ctx.fillRect(x, camY - 20, 2, height + 40);
            } else if (backdropKind === 'snow') {
                // 巨大な氷河クリスタル柱（上端から斜めに伸びる結晶）
                const topW = colW * 1.1;
                const midW = colW * 0.55;
                ctx.fillStyle = preset.pillar;
                ctx.beginPath();
                ctx.moveTo(x - topW / 2, camY - 20);
                ctx.lineTo(x + topW / 2, camY - 20);
                ctx.lineTo(x + midW / 2, camY + height * 0.55);
                ctx.lineTo(x + topW * 0.45, camY + height + 20);
                ctx.lineTo(x - topW * 0.45, camY + height + 20);
                ctx.lineTo(x - midW / 2, camY + height * 0.55);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = preset.rim;
                ctx.beginPath();
                ctx.moveTo(x - topW / 2, camY - 20);
                ctx.lineTo(x - topW / 2 + 5, camY - 20);
                ctx.lineTo(x - midW / 2 + 4, camY + height * 0.55);
                ctx.lineTo(x - topW * 0.45 + 5, camY + height + 20);
                ctx.lineTo(x - topW * 0.45, camY + height + 20);
                ctx.lineTo(x - midW / 2, camY + height * 0.55);
                ctx.closePath();
                ctx.fill();
            } else if (backdropKind === 'cave_orb') {
                // 2面（斜面・Orb 洞窟）: 斜めに傾斜した断層岩柱シルエット
                const skew = (i % 2 === 0 ? 1 : -1) * 48;
                ctx.fillStyle = preset.pillar;
                ctx.beginPath();
                ctx.moveTo(x - colW * 0.65, camY - 20);
                ctx.lineTo(x + colW * 0.65, camY - 20);
                ctx.lineTo(x + colW * 0.75 + skew, camY + height + 20);
                ctx.lineTo(x - colW * 0.75 + skew, camY + height + 20);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = preset.rim;
                ctx.beginPath();
                ctx.moveTo(x - colW * 0.65, camY - 20);
                ctx.lineTo(x - colW * 0.65 + 4, camY - 20);
                ctx.lineTo(x - colW * 0.75 + skew + 4, camY + height + 20);
                ctx.lineTo(x - colW * 0.75 + skew, camY + height + 20);
                ctx.closePath();
                ctx.fill();
            } else if (backdropKind === 'cave_town') {
                // 3面（黄金砂岩渓谷）: 段丘状に削られた砂岩メサ岩柱
                const stepY1 = camY + height * 0.34;
                const stepY2 = camY + height * 0.66;
                ctx.fillStyle = preset.pillar;
                ctx.beginPath();
                ctx.moveTo(x - colW * 0.55, camY - 20);
                ctx.lineTo(x + colW * 0.55, camY - 20);
                ctx.lineTo(x + colW * 0.55, stepY1);
                ctx.lineTo(x + colW * 0.78, stepY1 + 14);
                ctx.lineTo(x + colW * 0.78, stepY2);
                ctx.lineTo(x + colW * 0.96, stepY2 + 16);
                ctx.lineTo(x + colW * 0.96, camY + height + 20);
                ctx.lineTo(x - colW * 0.96, camY + height + 20);
                ctx.lineTo(x - colW * 0.96, stepY2 + 16);
                ctx.lineTo(x - colW * 0.78, stepY2);
                ctx.lineTo(x - colW * 0.78, stepY1 + 14);
                ctx.lineTo(x - colW * 0.55, stepY1);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = preset.rim;
                ctx.fillRect(x - colW * 0.55, camY - 20, 3, stepY1 - (camY - 20));
            } else {
                // cave / cave_mine / wet: 巨大鍾乳石柱シルエット＋環境リム
                const waist = colW * 0.52;
                const midY = camY + height * (0.35 + h2 * 0.3);
                ctx.fillStyle = preset.pillar;
                ctx.beginPath();
                ctx.moveTo(x - colW * 0.7, camY - 20);
                ctx.lineTo(x + colW * 0.7, camY - 20);
                ctx.lineTo(x + waist * 0.5, midY);
                ctx.lineTo(x + colW * 0.85, camY + height + 20);
                ctx.lineTo(x - colW * 0.85, camY + height + 20);
                ctx.lineTo(x - waist * 0.5, midY);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = preset.rim;
                ctx.beginPath();
                ctx.moveTo(x - colW * 0.7, camY - 20);
                ctx.lineTo(x - colW * 0.7 + 4, camY - 20);
                ctx.lineTo(x - waist * 0.5 + 3, midY);
                ctx.lineTo(x - colW * 0.85 + 4, camY + height + 20);
                ctx.lineTo(x - colW * 0.85, camY + height + 20);
                ctx.lineTo(x - waist * 0.5, midY);
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    /**
     * ワールド上の発光体からダイナミックブルームを加算合成する。
     * ワールド空間（translate(-camX, -camY) 済み）で呼び出す。
     */
    drawBloom(ctx, game, nowMs = Date.now()) {
        if (!game || !game.camera || !game.canvas) return;
        const cam = game.camera;
        const cv = game.canvas;
        const t = nowMs * 0.001;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        // 1) 自機アタッカー
        const p = game.player;
        if (p && p.alive) {
            const px = p.x + p.width / 2;
            const py = p.y + p.height / 2;
            // バイザー＆機体の淡い戦術シアン発光
            stampLight(ctx, px, py - 3, 24, '90, 220, 255', 0.16);
            if (p.hovering) {
                // 敵アタッカーと同じく、足下ではなく実際の背部バーナーノズル直下を控えめに照らす
                const noz = typeof p._hoverNozzle === 'function'
                    ? p._hoverNozzle()
                    : { x: px, y: p.y + 14 };
                const flick = 0.88 + 0.12 * Math.sin(t * 48);
                stampLight(ctx, noz.x, noz.y + 5, 28 * flick, '60, 215, 255', 0.28);
            }
            if (p.overdriveActive) {
                const pulse = 0.78 + 0.22 * Math.sin(t * 24);
                stampLight(ctx, px, py, 64 * pulse, '255, 200, 60', 0.38);
            }
        }

        // 2) キャリアー（母艦スラスター＆誘導灯）
        const c = game.carrier;
        if (c && c.alive && isInView(c, cam, cv, VIEW_CULL_MARGIN + 60)) {
            const cx = c.x + c.width / 2;
            const cy = c.y + c.height / 2;
            const thr = 0.86 + 0.14 * Math.sin(t * 32);
            stampLight(ctx, c.x + 12, c.y + c.height + 2, 46 * thr, '55, 195, 255', 0.32);
            stampLight(ctx, c.x + c.width - 12, c.y + c.height + 2, 46 * thr, '55, 195, 255', 0.32);
            stampLight(ctx, cx, cy, 78, '70, 150, 255', 0.14);
        }

        // 3) 自機・敵アタッカーの弾・ミサイル・グレネード（townKind で弾種を正確に判別し、敵と同程度の控えめな光彩に統一）
        for (const proj of game.projectiles || []) {
            if (!proj.alive) continue;
            if (!pointInView(proj.x, proj.y, 56, cam, cv)) continue;
            if (proj.townKind === 'bullet') {
                // マシンガン弾: 自機＝オレンジ系、敵＝黄色系（サイズは敵通常弾と同一、オレンジは視認性のため少しだけ明るく）
                const rgb = proj.isPlayerOwned ? '255, 145, 42' : '255, 225, 55';
                stampLight(ctx, proj.x, proj.y, 16, rgb, proj.isPlayerOwned ? 0.28 : 0.24);
            } else if (proj.townKind === 'grenade') {
                // グレネード: 自機＝落ち着いた緑系、敵＝赤系（強さは控えめに統一）
                const blink = 0.55 + 0.45 * Math.abs(Math.sin(t * 18));
                const rgb = proj.isPlayerOwned ? '85, 175, 105' : '255, 75, 65';
                stampLight(ctx, proj.x, proj.y, 18, rgb, (proj.isPlayerOwned ? 0.18 : 0.22) * blink);
            } else if (proj.isPlayerOwned === false) {
                // 敵ミサイル
                stampLight(ctx, proj.x, proj.y, 28, '255, 110, 60', 0.34);
            } else {
                // 自機ミサイル（敵ミサイルと同程度に引き締める）
                stampLight(ctx, proj.x, proj.y, 28, '255, 155, 55', 0.34);
            }
        }

        // 4) 敵弾・レーザー・反射ビーム・ミサイル
        for (const b of game.enemyBullets || []) {
            if (!b.alive) continue;
            if (b.isBaseLaser) {
                stampLight(ctx, b.x, b.y, 64, '40, 255, 160', 0.55);
            } else if (b.isReflectBeam) {
                stampLight(ctx, b.x, b.y, 48, '195, 90, 255', 0.48);
            } else if (b.isCruiseMissile) {
                stampLight(ctx, b.x, b.y, 58, '255, 70, 70', 0.50);
                stampLight(ctx, b.x, b.y, 32, '80, 235, 255', 0.36);
            } else if (b.isHomingMissile) {
                stampLight(ctx, b.x, b.y, 34, '255, 120, 45', 0.42);
            } else if (b.isBurstShell) {
                stampLight(ctx, b.x, b.y, 32, '190, 115, 255', 0.40);
            } else if (!b.isSpiderWeb) {
                if (pointInView(b.x, b.y, 42, cam, cv)) {
                    // 敵通常弾: 黄色系（自機MG弾と同じ控えめな強さ）
                    stampLight(ctx, b.x, b.y, 16, '255, 225, 55', 0.24);
                }
            }
        }

        // 5) 敵基地・強敵のコア光
        for (const e of game.enemies || []) {
            if (!e.alive || !isInView(e, cam, cv, VIEW_CULL_MARGIN)) continue;
            const ex = e.x + e.width / 2;
            const ey = e.y + e.height / 2;
            if (e.isBase) {
                const pulse = 0.85 + 0.15 * Math.sin(t * 4.5);
                const rgb = e.laserCharging ? '60, 255, 175' : '60, 190, 255';
                const rad = e.laserCharging ? 155 : 115;
                stampLight(ctx, ex, ey, rad * pulse, rgb, e.laserCharging ? 0.52 : 0.32);
            } else if (e.type === 'beam') {
                stampLight(ctx, ex, ey, 36, '175, 85, 255', 0.25);
            } else if (e.hovering) {
                const noz = typeof e._hoverNozzle === 'function'
                    ? e._hoverNozzle()
                    : { x: ex, y: e.y + 14 };
                stampLight(ctx, noz.x, noz.y + 5, 28, '255, 115, 65', 0.26);
            }
        }

        // 6) アイテム・Orb・バリア・電流床・地雷・フラッグ
        for (const item of game.pickups || []) {
            if (!item.alive) continue;
            const ix = item.x + (item.width || 16) / 2;
            const iy = item.y + (item.height || 16) / 2;
            const pulse = 0.72 + 0.28 * Math.sin(t * 6 + ix * 0.05);
            stampLight(ctx, ix, iy, 38 * pulse, '110, 255, 195', 0.30);
        }

        for (const orb of game.orbs || []) {
            if (!isInView(orb, cam, cv, VIEW_CULL_MARGIN)) continue;
            const ox = orb.x + orb.width / 2;
            const oy = orb.y + orb.height / 2;
            stampLight(ctx, ox, oy, 46, '145, 95, 255', 0.30);
        }

        for (const barrier of game.barriers || []) {
            if (!barrier.active || !isInView(barrier.fieldRect, cam, cv, VIEW_CULL_MARGIN)) continue;
            const r = barrier.fieldRect;
            const bx = r.x + r.width / 2;
            const step = 36;
            for (let by = r.y + step / 2; by < r.y + r.height; by += step) {
                stampLight(ctx, bx, by, 44, '75, 230, 255', 0.24);
            }
        }

        for (const floor of game.electricFloors || []) {
            if (!floor.active || !isInView(floor.rect, cam, cv, VIEW_CULL_MARGIN)) continue;
            const r = floor.rect;
            stampLight(ctx, r.x + r.width / 2, r.y + r.height / 2, Math.max(48, r.width * 0.65), '255, 225, 80', 0.38);
        }

        for (const mine of game.landmines || []) {
            if (!mine.alive || !isInView(mine, cam, cv, VIEW_CULL_MARGIN)) continue;
            const pulse = 0.35 + 0.65 * Math.abs(Math.sin(t * 5 + mine.x));
            stampLight(ctx, mine.x + mine.width / 2, mine.y + mine.height / 2, 22, '255, 55, 70', 0.24 * pulse);
        }

        if (game.flag && game.flag.alive) {
            const f = game.flag;
            const pulse = 0.8 + 0.2 * Math.sin(t * 5);
            stampLight(ctx, f.x + 8, f.y + 12, 72 * pulse, '255, 215, 70', 0.45);
        }

        // 7) 爆発・閃光パーティクル（上限を設けて爆発ラッシュでも 60fps 維持）
        let flashLights = 0;
        for (const pt of game.particles || []) {
            if (!pt.alive) continue;
            if (pt.maxSize !== undefined || pt.radius !== undefined) {
                const rad = (pt.maxSize || pt.radius || 20) * 2.2;
                const lifeRatio = pt.maxLifetime ? (pt.lifetime / pt.maxLifetime) : 0.6;
                stampLight(ctx, pt.x, pt.y, rad, '255, 190, 95', 0.42 * lifeRatio);
                if (++flashLights >= 28) break;
            }
        }

        // 8) 町の火災光（3〜7面の燃えている建物）
        const fire = game.map && game.map.town && game.map.town.fire;
        if (fire && fire.sources) {
            let fireLights = 0;
            for (const s of fire.sources) {
                if (!pointInView(s.x, s.y, 72, cam, cv)) continue;
                const fl = 0.82 + 0.18 * Math.sin(t * 17 + s.x);
                stampLight(ctx, s.x, s.y, 48 * fl, '255, 130, 45', 0.28);
                if (++fireLights >= 18) break;
            }
        }

        ctx.restore();
    }
}

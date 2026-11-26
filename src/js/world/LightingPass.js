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

/** 面ごとの大気ライト（ゴッドレイ＆浮遊ダスト）の配色 */
const ATMOSPHERE_PRESETS = {
    cave: { ray: '110, 175, 255', dust: '180, 215, 255', rayAlpha: 0.055, count: 38 },
    wet: { ray: '70, 220, 240', dust: '130, 245, 255', rayAlpha: 0.075, count: 44 },
    snow: { ray: '190, 230, 255', dust: '230, 246, 255', rayAlpha: 0.070, count: 52 },
    fog: { ray: '185, 200, 225', dust: '255, 195, 130', rayAlpha: 0.065, count: 46 },
    machine: { ray: '120, 175, 255', dust: '160, 210, 255', rayAlpha: 0.050, count: 36 },
};

export class LightingPass {
    /**
     * 遠景の直上・地形の奥に描くボリューメトリック光筋と浮遊ダスト。
     * カメラ空間の座標 (camX, camY) がすでに translate(-camX, -camY) されている前提で呼ぶ。
     */
    drawAtmosphere(ctx, camX, camY, width, height, backdropKind = 'cave', nowMs = Date.now()) {
        const preset = ATMOSPHERE_PRESETS[backdropKind] || ATMOSPHERE_PRESETS.cave;
        const t = nowMs * 0.001;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        // 1) 斜めに差し込むボリューメトリック光筋（視差 0.25）
        const raySpacing = 340;
        const parallaxX = camX * 0.25;
        const firstIdx = Math.floor((parallaxX - 240) / raySpacing);
        const lastIdx = Math.ceil((parallaxX + width + 240) / raySpacing);

        for (let i = firstIdx; i <= lastIdx; i++) {
            const h1 = hash01(i * 97 + 13);
            if (h1 < 0.35) continue;
            const h2 = hash01(i * 193 + 7);
            const topX = camX + (i * raySpacing - parallaxX) + h2 * 120;
            const topY = camY - 20;
            const beamW = 75 + h1 * 110;
            const slant = 160 + h2 * 120;
            const pulse = 0.72 + 0.28 * Math.sin(t * (0.45 + h2 * 0.35) + i * 1.7);
            const alpha = preset.rayAlpha * pulse;

            const grad = ctx.createLinearGradient(topX, topY, topX + slant * 0.6, camY + height * 0.92);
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

        // 2) 視差つき浮遊ダスト（2層：遠景0.4x / 中景0.72x）
        for (let i = 0; i < preset.count; i++) {
            const layer = (i % 2 === 0) ? 0.42 : 0.72;
            const hA = hash01(i * 31 + 1);
            const hB = hash01(i * 67 + 3);
            const hC = hash01(i * 131 + 9);
            const driftX = t * (8 + hC * 16) * (i % 3 === 0 ? -1 : 1);
            const driftY = Math.sin(t * (0.6 + hA) + i) * 14 + t * (4 + hB * 7);

            const sx = (((hA * width - camX * layer + driftX) % width) + width) % width;
            const sy = (((hB * height - camY * layer + driftY) % height) + height) % height;
            const r = (layer > 0.6 ? 1.8 : 1.1) + hC * 1.2;
            const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * (1.2 + hB * 1.8) + i * 2.3));

            ctx.fillStyle = `rgba(${preset.dust}, ${(0.12 + layer * 0.22) * twinkle})`;
            ctx.beginPath();
            ctx.arc(camX + sx, camY + sy, r, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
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
            stampLight(ctx, px, py - 3, 30, '90, 220, 255', 0.22);
            if (p.hovering) {
                const flick = 0.85 + 0.15 * Math.sin(t * 48);
                stampLight(ctx, px, p.y + p.height + 6, 56 * flick, '60, 215, 255', 0.44);
                stampLight(ctx, px, p.y + p.height + 4, 24, '220, 250, 255', 0.45);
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

        // 3) 自機弾・ミサイル・グレネード
        for (const proj of game.projectiles || []) {
            if (!proj.alive) continue;
            if (!isInView({ x: proj.x - 16, y: proj.y - 16, width: 32, height: 32 }, cam, cv, 40)) continue;
            if (proj.isPlayerOwned === false) {
                stampLight(ctx, proj.x, proj.y, 28, '255, 110, 60', 0.35);
            } else if (proj.fuseTimer !== undefined) {
                // グレネード
                const blink = 0.4 + 0.6 * Math.abs(Math.sin(t * 20));
                stampLight(ctx, proj.x, proj.y, 26, '255, 175, 45', 0.32 * blink);
            } else if (proj.isPlayerOwned) {
                // ミサイル
                stampLight(ctx, proj.x, proj.y, 34, '255, 165, 55', 0.42);
                stampLight(ctx, proj.x, proj.y, 16, '140, 235, 255', 0.35);
            } else {
                // MG 弾
                stampLight(ctx, proj.x, proj.y, 18, '255, 230, 110', 0.28);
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
                if (isInView({ x: b.x - 12, y: b.y - 12, width: 24, height: 24 }, cam, cv, 30)) {
                    stampLight(ctx, b.x, b.y, 18, '255, 200, 70', 0.28);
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
                stampLight(ctx, ex, e.y + e.height + 4, 34, '255, 115, 65', 0.28);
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
                if (!isInView({ x: s.x - 32, y: s.y - 32, width: 64, height: 64 }, cam, cv, 40)) continue;
                const fl = 0.82 + 0.18 * Math.sin(t * 17 + s.x);
                stampLight(ctx, s.x, s.y, 48 * fl, '255, 130, 45', 0.28);
                if (++fireLights >= 18) break;
            }
        }

        ctx.restore();
    }
}

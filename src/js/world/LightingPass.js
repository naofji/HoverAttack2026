// ============================================
// LightingPass - HoverAttack2026 中景立体リブ回廊・動的ライティング＆大気光筋（HD-2D）
// ============================================
//
// 物理・当たり判定・RNG には一切触れない純粋な描画レイヤー。
// 1. drawAtmosphere(): 遠景（CaveBackdrop: 0.25x）の直上に、ギーガー調の立体湾曲リブアーチ中景
//    （0.50x 縦横等速）とボリューメトリック光筋（ゴッドレイ）・視差ダストを描く。
//    中景は大きく開けたアーチ窓（約78%透過）で構成し、洞窟の上中下どこにいても奥の0.25x遠景との
//    立体的な重なり・奥行きを感じられるようにする（ブラウザではシームレスタイルへ事前キャッシュ）。
// 2. drawBloom(): 機体・弾・爆発・コア・バリア・炎などの発光体を、事前キャッシュした
//    ラジアルライトスプライトの加算合成（'lighter'）で照らし出す。
//    ctx.shadowBlur を大量に呼ばずに済むため 60fps を軽く保てる。

import { isInView } from '../utils/viewCull.js';
import { VIEW_CULL_MARGIN } from '../utils/Constants.js';
import { drawNaturalRockRib, drawSculptedRib } from './backdrop/primitives.js';

const LIGHT_SPRITE_SIZE = 96;
/** 遠景（0.25x）と前景（1.0x）の中間を担う中景立体リブ回廊の等方視差倍率 */
export const MIDGROUND_PARALLAX = 0.50;
/** 全7面共通の画面サイズ超えシームレス中景原盤（1画面 1366×768 内に繰り返しが出ない広さ） */
const MIDGROUND_SHEET_W = 1600;
const MIDGROUND_SHEET_H = 1024;

/** 一時オブジェクトを作らず点 (x, y) の画面内判定を行う（弾・火元ループの GC 削減） */
function pointInView(x, y, margin, cam, cv) {
    return x + margin >= cam.x
        && x - margin <= cam.x + cv.width
        && y + margin >= cam.y
        && y - margin <= cam.y + cv.height;
}

/** 色ごとのソフトライト用オフスクリーンキャッシュ（ブラウザ環境のみ作成） */
const lightCache = new Map();

/** ステージ別・中景立体リブアーチのシームレス2Dタイルキャッシュ（ブラウザ環境のみ作成） */
const midgroundTileCache = new Map();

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

/** 決定的な簡易ハッシュ（0..1）。大気ダスト・中景ノード配置に使い Math.random を消費しない */
function hash01(n) {
    let h = Math.imul(n | 0, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((h ^ (h >>> 13)) >>> 0) / 0xFFFFFFFF;
}

/**
 * 7ステージ別の大気・中景立体リブ（0.50x）配色＆自然→ギーガー深層進行パラメータ（違いは表の1行で管理）。
 * 前景ブロック（16px）に対して大きすぎない適正縮尺に抑えつつ、
 * 1〜3面は 1600×1024 の非周期・自然洞窟原盤で繰り返しパターン感を消し、
 * 4面→7面へ進むにつれて規律あるギーガー調アーチが大きく迫り・緻密化していく。
 */
export const ATMOSPHERE_PRESETS = {
    cave: {
        stage: 1, bioMorph: 0.00, detailLevel: 1, motif: 'mine',
        ray: '165, 135, 100', dust: '205, 170, 120',
        midBase: 'rgba(13, 7, 4, 0.90)', midHi: 'rgba(30, 18, 10, 0.58)', midShadow: 'rgba(0, 1, 4, 0.58)',
        rim: 'rgba(165, 118, 72, 0.085)', accent: 'rgba(195, 135, 65, 0.16)',
        cellW: 200, cellH: 160, ribThick: 8.5, segments: 0, skewX: 0, jitter: 34,
        hasCrossTendon: false, doubleRib: false, flangeEvery: 0,
        rayAlpha: 0.032, count: 28,
    },
    cave_mine: {
        stage: 1, bioMorph: 0.00, detailLevel: 1, motif: 'mine',
        ray: '175, 135, 88', dust: '210, 165, 115',
        midBase: 'rgba(14, 7, 3, 0.90)', midHi: 'rgba(32, 19, 10, 0.58)', midShadow: 'rgba(0, 1, 4, 0.58)',
        rim: 'rgba(175, 118, 68, 0.085)', accent: 'rgba(200, 136, 64, 0.16)',
        cellW: 200, cellH: 160, ribThick: 8.5, segments: 0, skewX: 0, jitter: 34,
        hasCrossTendon: false, doubleRib: false, flangeEvery: 0,
        rayAlpha: 0.034, count: 28,
    },
    cave_orb: {
        stage: 2, bioMorph: 0.12, detailLevel: 2, motif: 'orb',
        ray: '160, 105, 200', dust: '195, 145, 220',
        midBase: 'rgba(15, 7, 7, 0.90)', midHi: 'rgba(36, 18, 18, 0.58)', midShadow: 'rgba(2, 0, 5, 0.62)',
        rim: 'rgba(155, 102, 210, 0.095)', accent: 'rgba(165, 100, 220, 0.18)',
        cellW: 230, cellH: 180, ribThick: 10.0, segments: 2, skewX: 24, jitter: 28,
        hasCrossTendon: false, doubleRib: false, flangeEvery: 0,
        rayAlpha: 0.032, count: 28,
    },
    cave_town: {
        stage: 3, bioMorph: 0.28, detailLevel: 3, motif: 'town',
        ray: '205, 168, 95', dust: '215, 182, 118',
        midBase: 'rgba(16, 11, 3, 0.90)', midHi: 'rgba(38, 28, 10, 0.58)', midShadow: 'rgba(2, 1, 0, 0.60)',
        rim: 'rgba(195, 152, 78, 0.090)', accent: 'rgba(205, 150, 62, 0.17)',
        cellW: 268, cellH: 205, ribThick: 11.8, segments: 4, skewX: 0, jitter: 18,
        hasCrossTendon: true, doubleRib: false, flangeEvery: 0,
        rayAlpha: 0.034, count: 28,
    },
    wet: {
        stage: 4, bioMorph: 0.50, detailLevel: 4, motif: 'wet',
        ray: '58, 198, 205', dust: '105, 220, 225',
        midBase: 'rgba(4, 14, 18, 0.91)', midHi: 'rgba(11, 34, 40, 0.58)', midShadow: 'rgba(0, 3, 6, 0.62)',
        rim: 'rgba(62, 200, 196, 0.095)', accent: 'rgba(58, 205, 198, 0.18)',
        cellW: 315, cellH: 235, ribThick: 13.8, segments: 7, skewX: 0, jitter: 10,
        hasCrossTendon: true, doubleRib: true, flangeEvery: 0,
        rayAlpha: 0.038, count: 32,
    },
    snow: {
        stage: 5, bioMorph: 0.72, detailLevel: 5, motif: 'snow',
        ray: '155, 205, 235', dust: '210, 228, 245',
        midBase: 'rgba(9, 17, 28, 0.89)', midHi: 'rgba(24, 41, 60, 0.58)', midShadow: 'rgba(1, 4, 10, 0.58)',
        rim: 'rgba(165, 210, 238, 0.11)', accent: 'rgba(175, 218, 240, 0.18)',
        cellW: 372, cellH: 270, ribThick: 16.2, segments: 10, skewX: 0, jitter: 7,
        hasCrossTendon: true, doubleRib: true, flangeEvery: 0,
        rayAlpha: 0.036, count: 36,
    },
    fog: {
        stage: 6, bioMorph: 0.88, detailLevel: 6, motif: 'fog',
        ray: '155, 170, 192', dust: '205, 168, 118',
        midBase: 'rgba(10, 11, 14, 0.90)', midHi: 'rgba(24, 26, 31, 0.56)', midShadow: 'rgba(0, 1, 3, 0.60)',
        rim: 'rgba(165, 148, 122, 0.085)', accent: 'rgba(195, 134, 65, 0.16)',
        cellW: 440, cellH: 310, ribThick: 19.0, segments: 14, skewX: 0, jitter: 4,
        hasCrossTendon: true, doubleRib: true, flangeEvery: 3,
        rayAlpha: 0.034, count: 28,
    },
    machine: {
        stage: 7, bioMorph: 1.00, detailLevel: 7, motif: 'machine',
        ray: '82, 155, 225', dust: '125, 192, 235',
        midBase: 'rgba(8, 11, 20, 0.92)', midHi: 'rgba(23, 30, 48, 0.62)', midShadow: 'rgba(0, 1, 6, 0.66)',
        rim: 'rgba(58, 170, 220, 0.11)', accent: 'rgba(48, 178, 225, 0.19)',
        cellW: 520, cellH: 355, ribThick: 22.0, segments: 20, skewX: 0, jitter: 0,
        hasCrossTendon: true, doubleRib: true, flangeEvery: 3,
        rayAlpha: 0.032, count: 26,
    },
};

/**
 * 1〜3面（自然洞窟・地下町の過渡期）専用の非周期 1600×1024 シームレス中景原盤を描く。
 * 格子セルに頼らず、画面（1366×768）より広い1枚の領域に多様な長さ・傾き・太さの
 * 自然岩橋・鍾乳岩塊・（3面のみ）手彫り石造アーチを自由配置するため、画面内に繰り返しが出ない。
 */
function renderNaturalMidgroundSheet(ctx, offsetX, offsetY, preset, wrapEdges = false) {
    const W = MIDGROUND_SHEET_W;
    const H = MIDGROUND_SHEET_H;
    const seedBase = preset.stage * 997 + 31;
    const slantBias = (preset.skewX || 0) * 1.4;
    const roughness = Math.max(0.45, 1.0 - preset.bioMorph * 1.6);

    const drawWrapped = (cx, cy, margin, drawFn) => {
        if (!wrapEdges) {
            drawFn(offsetX, offsetY);
            return;
        }
        const oxs = [0];
        if (cx < margin) oxs.push(W);
        if (cx > W - margin) oxs.push(-W);
        const oys = [0];
        if (cy < margin) oys.push(H);
        if (cy > H - margin) oys.push(-H);
        for (const ox of oxs) {
            for (const oy of oys) drawFn(offsetX + ox, offsetY + oy);
        }
    };

    // 1) 長さ・角度・曲率がすべて異なる14本の自然な岩橋・斜め岩アーチ（格子感ゼロ）
    const bridgeCount = preset.bioMorph < 0.25 ? 14 : 11;
    for (let i = 0; i < bridgeCount; i++) {
        const s = seedBase + i * 73;
        // 黄金比ベースの準一様配置でダマや空白の偏りを防ぎつつ不規則に見せる
        const cx = ((i * 0.6180339 + hash01(s) * 0.14) % 1) * W;
        const cy = ((i * 0.3819660 + hash01(s + 1) * 0.16) % 1) * H;
        const len = 135 + hash01(s + 2) * 185;
        const angle = (hash01(s + 3) - 0.5) * 1.55 + (preset.stage === 2 ? 0.32 : 0);
        const dx = Math.cos(angle) * len * 0.5;
        const dy = Math.sin(angle) * len * 0.5;
        const bend = (hash01(s + 4) - 0.5) * 120;
        const thick = preset.ribThick * (0.78 + hash01(s + 5) * 0.95);
        const hasStal = preset.bioMorph < 0.25 && hash01(s + 6) < 0.72;

        drawWrapped(cx, cy, len * 0.75 + 40, (ox, oy) => {
            drawNaturalRockRib(
                ctx,
                ox + cx - dx, oy + cy - dy,
                ox + cx - Math.sin(angle) * bend + slantBias * 0.3, oy + cy + Math.cos(angle) * bend,
                ox + cx + dx + slantBias * 0.5, oy + cy + dy,
                {
                    thickness: thick,
                    baseColor: preset.midBase,
                    highlightColor: preset.midHi,
                    shadowColor: preset.midShadow,
                    rimColor: preset.rim,
                    roughness,
                    seed: s + 9,
                    stalactites: hasStal,
                },
            );
            if (preset.motif === 'orb' && hash01(s + 12) < 0.45) {
                ctx.fillStyle = preset.accent;
                ctx.fillRect(ox + cx - 2.2, oy + cy - 0.8, 4.4, 2.0);
            }
        });
    }

    // 2) 10個の不規則な鍾乳岩の垂れ下がり・岩の張り出し（長短バラバラで自然な洞窟の凹凸を作る）
    const spurCount = preset.bioMorph < 0.25 ? 10 : 6;
    for (let i = 0; i < spurCount; i++) {
        const s = seedBase + 500 + i * 67;
        const cx = ((i * 0.754877 + hash01(s) * 0.15) % 1) * W;
        const cy = ((i * 0.569840 + hash01(s + 1) * 0.15) % 1) * H;
        const h = 65 + hash01(s + 2) * 95;
        const lean = (hash01(s + 3) - 0.5) * 58 + slantBias * 0.4;
        const thick = preset.ribThick * (0.72 + hash01(s + 4) * 0.85);

        drawWrapped(cx, cy, h + 30, (ox, oy) => {
            drawNaturalRockRib(
                ctx,
                ox + cx - lean * 0.4, oy + cy - h * 0.5,
                ox + cx + lean * 0.2, oy + cy,
                ox + cx + lean * 0.5, oy + cy + h * 0.5,
                {
                    thickness: thick,
                    baseColor: preset.midBase,
                    highlightColor: preset.midHi,
                    shadowColor: preset.midShadow,
                    rimColor: preset.rim,
                    roughness,
                    seed: s + 17,
                    stalactites: preset.bioMorph < 0.25,
                },
            );
        });
    }

    // 3) 3面（地下の町）: 自然岩窟のところどころに手彫りの石造アーチ＆段付き要石を織り込む
    if (preset.bioMorph >= 0.25) {
        const archCount = 8;
        for (let i = 0; i < archCount; i++) {
            const s = seedBase + 900 + i * 83;
            const cx = ((i * 0.6180339 + 0.22 + hash01(s) * 0.10) % 1) * W;
            const cy = ((i * 0.4142135 + 0.15 + hash01(s + 1) * 0.12) % 1) * H;
            const span = 150 + hash01(s + 2) * 95;
            const rise = 90 + hash01(s + 3) * 55;
            const thick = preset.ribThick * (0.85 + hash01(s + 4) * 0.30);

            drawWrapped(cx, cy, span * 0.7 + 40, (ox, oy) => {
                drawSculptedRib(
                    ctx,
                    ox + cx - span * 0.5, oy + cy + rise * 0.45,
                    ox + cx, oy + cy - rise * 0.95,
                    ox + cx + span * 0.5, oy + cy + rise * 0.45,
                    {
                        thickness: thick,
                        baseColor: preset.midBase,
                        highlightColor: preset.midHi,
                        shadowColor: preset.midShadow,
                        rimColor: preset.rim,
                        segments: preset.segments,
                    },
                );
                // 頂点の段付き石造キーストーン（地下町の建築モチーフ）
                const kw = thick * 1.9;
                const apexY = oy + cy - rise * 0.25;
                ctx.fillStyle = preset.midShadow;
                ctx.fillRect(ox + cx - kw * 0.5 + 2, apexY - 7 + 3, kw, 12);
                ctx.fillStyle = preset.midBase;
                ctx.fillRect(ox + cx - kw * 0.5, apexY - 7, kw, 11);
                ctx.fillStyle = preset.midHi;
                ctx.fillRect(ox + cx - kw * 0.5, apexY - 7, kw, 3.0);
                ctx.fillStyle = preset.rim;
                ctx.fillRect(ox + cx - kw * 0.5, apexY - 7, kw, 1.1);
            });
        }
    }
}

/** 2次ベジェ曲線上の点 (t: 0..1) を返す */
function quadPoint(x0, y0, cx, cy, x1, y1, t) {
    const u = 1 - t;
    return {
        x: u * u * x0 + 2 * u * t * cx + t * t * x1,
        y: u * u * y0 + 2 * u * t * cy + t * t * y1,
    };
}

/** 4〜7面用の立体関節ボス（大小さまざまに非対称配置する生体機械ジョイント）を描く */
function drawSculptedBoss(ctx, nx, ny, rx, ry, preset, kind) {
    const { detailLevel, motif } = preset;
    const drawOval = (cx, cy, rX, rY) => {
        ctx.beginPath();
        if (typeof ctx.ellipse === 'function') {
            ctx.ellipse(cx, cy, rX, rY, 0, 0, Math.PI * 2);
        } else if (typeof ctx.arc === 'function') {
            ctx.arc(cx, cy, (rX + rY) * 0.5, 0, Math.PI * 2);
        } else {
            ctx.moveTo(cx - rX, cy);
            ctx.lineTo(cx, cy - rY);
            ctx.lineTo(cx + rX, cy);
            ctx.lineTo(cx, cy + rY);
            ctx.closePath();
        }
    };

    ctx.fillStyle = preset.midShadow;
    drawOval(nx + 2.8, ny + 3.6, rx + 3.2, ry + 3.2);
    ctx.fill();

    ctx.fillStyle = preset.midBase;
    drawOval(nx, ny, rx, ry);
    ctx.fill();

    ctx.fillStyle = preset.midHi;
    drawOval(nx - rx * 0.22, ny - ry * 0.22, rx * 0.55, ry * 0.52);
    ctx.fill();

    ctx.strokeStyle = preset.rim;
    ctx.lineWidth = 1.1;
    drawOval(nx - 0.8, ny - 0.8, rx * 0.92, ry * 0.92);
    ctx.stroke();

    if (detailLevel >= 5) {
        ctx.strokeStyle = preset.midShadow;
        ctx.lineWidth = 1.9;
        drawOval(nx, ny, rx * 0.66, ry * 0.66);
        ctx.stroke();
        ctx.strokeStyle = preset.rim;
        ctx.lineWidth = 0.9;
        drawOval(nx - 0.6, ny - 0.6, rx * 0.64, ry * 0.64);
        ctx.stroke();
    }

    if (motif === 'fog' || motif === 'machine') {
        const notches = motif === 'machine' ? 12 : 8;
        ctx.strokeStyle = preset.midShadow;
        ctx.lineWidth = motif === 'machine' ? 2.0 : 1.7;
        for (let k = 0; k < notches; k++) {
            const ang = (k / notches) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(nx + Math.cos(ang) * rx * 0.40, ny + Math.sin(ang) * ry * 0.40);
            ctx.lineTo(nx + Math.cos(ang) * rx * 0.96, ny + Math.sin(ang) * ry * 0.96);
            ctx.stroke();
        }
        if (motif === 'machine') {
            ctx.fillStyle = preset.rim;
            for (let k = 0; k < 12; k++) {
                const ang = ((k + 0.5) / 12) * Math.PI * 2;
                ctx.fillRect(nx + Math.cos(ang) * rx * 0.78 - 1.1, ny + Math.sin(ang) * ry * 0.78 - 1.1, 2.2, 2.2);
            }
        }
    }

    ctx.fillStyle = preset.midShadow;
    drawOval(nx, ny + 1, rx * 0.28, ry * 0.34);
    ctx.fill();
    if (kind === 'machine' || motif === 'machine') {
        ctx.fillStyle = preset.accent;
        ctx.fillRect(nx - 4.5, ny - 0.9, 9, 1.8);
    }
}

/**
 * 4〜7面専用の「非周期 1600×1024 オーガニック・ギーガー調中景原盤」を描く。
 * 菱形格子タイルを完全に廃止し、幅・高さ・傾き・太さがすべて異なる非対称の生体機械アーチ、
 * 骨ピストン横支柱、斜めにうねる生体ケーブル束、不規則配置の装甲関節ボスを
 * 1画面より広い原盤へ有機構成することで、壁紙のような繰り返し感を完全に消す。
 */
function renderGigerMidgroundSheet(ctx, offsetX, offsetY, preset, kind, wrapEdges = false) {
    const W = MIDGROUND_SHEET_W;
    const H = MIDGROUND_SHEET_H;
    const {
        cellW, cellH, ribThick, segments,
        detailLevel, motif, doubleRib, flangeEvery,
    } = preset;
    const seedBase = preset.stage * 1301 + 73;
    const segHi = preset.rim;

    const drawWrapped = (cx, cy, margin, drawFn) => {
        if (!wrapEdges) {
            drawFn(offsetX, offsetY);
            return;
        }
        const oxs = [0];
        if (cx < margin) oxs.push(W);
        if (cx > W - margin) oxs.push(-W);
        const oys = [0];
        if (cy < margin) oys.push(H);
        if (cy > H - margin) oys.push(-H);
        for (const ox of oxs) {
            for (const oy of oys) drawFn(offsetX + ox, offsetY + oy);
        }
    };

    // 1) 斜めにうねり渡る長大な生体導管・臍帯ホース束（背面の骨格ネットワーク）
    const conduitCount = 5 + (detailLevel - 4) * 2; // 4面:5 → 7面:11
    for (let i = 0; i < conduitCount; i++) {
        const s = seedBase + 100 + i * 79;
        const cx = ((i * 0.754877 + hash01(s) * 0.16) % 1) * W;
        const cy = ((i * 0.569840 + hash01(s + 1) * 0.16) % 1) * H;
        const len = 210 + hash01(s + 2) * 270;
        const ang = (hash01(s + 3) - 0.5) * 1.65;
        const dx = Math.cos(ang) * len * 0.5;
        const dy = Math.sin(ang) * len * 0.5;
        const bend = (hash01(s + 4) - 0.5) * 140;
        const thick = Math.max(4.5, ribThick * (0.30 + hash01(s + 5) * 0.24));
        const pair = detailLevel >= 6 && hash01(s + 6) < 0.65;

        drawWrapped(cx, cy, len * 0.72 + 40, (ox, oy) => {
            const x0 = ox + cx - dx;
            const y0 = oy + cy - dy;
            const x1 = ox + cx + dx;
            const y1 = oy + cy + dy;
            const qx = ox + cx - Math.sin(ang) * bend;
            const qy = oy + cy + Math.cos(ang) * bend;
            const opts = {
                thickness: thick,
                baseColor: preset.midBase,
                highlightColor: preset.midHi,
                shadowColor: preset.midShadow,
                rimColor: preset.rim,
                segments: Math.max(6, Math.round(segments * 0.72)),
                segmentHighlight: detailLevel >= 6 ? segHi : null,
                flangeEvery,
            };
            drawSculptedRib(ctx, x0, y0, qx, qy, x1, y1, opts);
            if (pair) {
                const pOff = thick * 1.45;
                drawSculptedRib(
                    ctx,
                    x0 - Math.sin(ang) * pOff, y0 + Math.cos(ang) * pOff,
                    qx - Math.sin(ang) * pOff, qy + Math.cos(ang) * pOff,
                    x1 - Math.sin(ang) * pOff, y1 + Math.cos(ang) * pOff,
                    { ...opts, thickness: Math.max(3.6, thick * 0.72) },
                );
            }
        });
    }

    // 2) 幅・高さ・傾き・太さがすべて異なる非対称の生体機械リブアーチ群
    // 4面: 10基 → 5面: 9基 → 6面: 8基 → 7面: 7基（サイズが大きくなる分だけ本数を絞り開放窓を保つ）
    const archCount = Math.max(7, 14 - detailLevel);
    for (let i = 0; i < archCount; i++) {
        const s = seedBase + 500 + i * 97;
        const cx = ((i * 0.6180339 + hash01(s) * 0.12) % 1) * W;
        const cy = ((i * 0.3819660 + hash01(s + 1) * 0.14) % 1) * H;
        const scaleVar = 0.74 + hash01(s + 2) * 0.52;
        const span = cellW * scaleVar;
        const rise = cellH * (0.68 + hash01(s + 3) * 0.50);
        const tilt = (hash01(s + 4) - 0.5) * 0.72; // 非対称に傾けて壁紙感を消す
        const invert = hash01(s + 5) < 0.30 ? -1 : 1; // 約3割は下向きアーチ（揺りかご肋骨）にして変化を出す
        const thick = ribThick * (0.76 + hash01(s + 6) * 0.44);
        const cosT = Math.cos(tilt);
        const sinT = Math.sin(tilt);

        const toWorld = (ox, oy, lx, ly) => ({
            x: ox + cx + lx * cosT - ly * sinT,
            y: oy + cy + lx * sinT + ly * cosT,
        });

        drawWrapped(cx, cy, Math.max(span, rise) * 0.85 + 60, (ox, oy) => {
            const p0 = toWorld(ox, oy, -span * 0.5, rise * 0.38 * invert);
            const p1 = toWorld(ox, oy, span * 0.5, rise * 0.38 * invert);
            const pc = toWorld(ox, oy, (hash01(s + 7) - 0.5) * span * 0.22, -rise * 0.92 * invert);

            const ribOpts = {
                thickness: thick,
                baseColor: preset.midBase,
                highlightColor: preset.midHi,
                shadowColor: preset.midShadow,
                rimColor: preset.rim,
                segments: Math.max(6, Math.round(segments * (0.75 + scaleVar * 0.30))),
                segmentHighlight: segHi,
                flangeEvery,
            };
            drawSculptedRib(ctx, p0.x, p0.y, pc.x, pc.y, p1.x, p1.y, ribOpts);

            // 平行する補助導管リブ＋5〜7面の骨ピストン横支柱
            if (doubleRib) {
                const gap = thick * 1.15 * invert;
                const s0 = toWorld(ox, oy, -span * 0.46, rise * 0.38 * invert + gap);
                const s1 = toWorld(ox, oy, span * 0.46, rise * 0.38 * invert + gap);
                const sc = toWorld(ox, oy, (hash01(s + 7) - 0.5) * span * 0.22, -rise * 0.92 * invert + gap * 1.2);
                drawSculptedRib(ctx, s0.x, s0.y, sc.x, sc.y, s1.x, s1.y, {
                    thickness: Math.max(5.0, thick * 0.36),
                    baseColor: preset.midBase,
                    highlightColor: preset.midHi,
                    shadowColor: preset.midShadow,
                    rimColor: preset.rim,
                    segments: Math.max(5, segments - 3),
                    segmentHighlight: detailLevel >= 6 ? segHi : null,
                    flangeEvery,
                });

                if (detailLevel >= 5) {
                    const braceTs = detailLevel >= 7
                        ? [0.16, 0.30, 0.44, 0.58, 0.72, 0.85]
                        : detailLevel >= 6
                            ? [0.22, 0.42, 0.62, 0.80]
                            : [0.28, 0.54, 0.78];
                    const braceThick = Math.max(3.2, thick * 0.16);
                    for (const bt of braceTs) {
                        const mp = quadPoint(p0.x, p0.y, pc.x, pc.y, p1.x, p1.y, bt);
                        const sp = quadPoint(s0.x, s0.y, sc.x, sc.y, s1.x, s1.y, bt);
                        drawSculptedRib(ctx, mp.x, mp.y, (mp.x + sp.x) * 0.5, (mp.y + sp.y) * 0.5 + 2, sp.x, sp.y, {
                            thickness: braceThick,
                            baseColor: preset.midBase,
                            highlightColor: preset.midHi,
                            shadowColor: preset.midShadow,
                            rimColor: preset.rim,
                            segments: 2,
                        });
                    }
                }
            }

            // 6〜7面: アーチの下側へ垂れ下がる臍帯ホース＆生体腱
            if (detailLevel >= 6) {
                const hL = quadPoint(p0.x, p0.y, pc.x, pc.y, p1.x, p1.y, 0.24);
                const hR = quadPoint(p0.x, p0.y, pc.x, pc.y, p1.x, p1.y, 0.76);
                const dip = rise * (detailLevel >= 7 ? 0.48 : 0.34);
                drawSculptedRib(ctx, hL.x, hL.y, (hL.x + hR.x) * 0.5, Math.max(hL.y, hR.y) + dip, hR.x, hR.y, {
                    thickness: detailLevel >= 7 ? 5.6 : 4.6,
                    baseColor: preset.midBase,
                    highlightColor: preset.midHi,
                    shadowColor: preset.midShadow,
                    rimColor: preset.rim,
                    segments: detailLevel >= 7 ? 12 : 8,
                    segmentHighlight: segHi,
                });
            }

            // 4面（シダ弧）・5面（つらら影）の控えめな面アレンジ
            const apex = quadPoint(p0.x, p0.y, pc.x, pc.y, p1.x, p1.y, 0.5);
            if (motif === 'wet') {
                ctx.strokeStyle = preset.midBase;
                ctx.lineWidth = 1.8;
                for (const tPos of [0.26, 0.74]) {
                    const pt = quadPoint(p0.x, p0.y, pc.x, pc.y, p1.x, p1.y, tPos);
                    const dir = tPos < 0.5 ? 1 : -1;
                    ctx.beginPath();
                    ctx.moveTo(pt.x, pt.y + 3);
                    if (typeof ctx.quadraticCurveTo === 'function') {
                        ctx.quadraticCurveTo(pt.x + dir * 13, pt.y + 20, pt.x + dir * 6, pt.y + 42);
                    } else {
                        ctx.lineTo(pt.x + dir * 6, pt.y + 42);
                    }
                    ctx.stroke();
                }
            } else if (motif === 'snow' && invert > 0) {
                for (const [dx, len] of [[-20, 16], [0, 26], [20, 14]]) {
                    const ix = apex.x + dx;
                    const iy = apex.y + thick * 0.35;
                    ctx.fillStyle = preset.midBase;
                    ctx.beginPath();
                    ctx.moveTo(ix - 3.6, iy);
                    ctx.lineTo(ix + 3.6, iy);
                    ctx.lineTo(ix, iy + len);
                    ctx.closePath();
                    ctx.fill();
                    ctx.fillStyle = preset.rim;
                    ctx.beginPath();
                    ctx.moveTo(ix - 1.6, iy);
                    ctx.lineTo(ix, iy);
                    ctx.lineTo(ix - 0.4, iy + len * 0.7);
                    ctx.closePath();
                    ctx.fill();
                }
            }

            // 不規則に選んだアーチ端・頂点へ立体関節ボスを添える（格子状の均等配置にしない）
            const bossPos = (i % 3 === 0) ? apex : (i % 3 === 1 ? p0 : p1);
            const bScale = 0.80 + hash01(s + 11) * 0.42;
            const brx = thick * (0.88 + detailLevel * 0.04) * bScale;
            const bry = thick * (1.02 + detailLevel * 0.04) * bScale;
            drawSculptedBoss(ctx, bossPos.x, bossPos.y, brx, bry, preset, kind);
        });
    }
}

/** ブラウザ環境で全7面共通の 1600×1024 画面超えシームレス中景原盤を1度だけ焼き込む */
function getMidgroundVaultTile(kind, preset) {
    if (!canUseOffscreenCanvas()) return null;
    const cached = midgroundTileCache.get(kind);
    if (cached) return cached;

    const cv = document.createElement('canvas');
    cv.width = MIDGROUND_SHEET_W;
    cv.height = MIDGROUND_SHEET_H;
    const g = cv.getContext('2d');
    if (!g) return null;

    if (preset.bioMorph < 0.35) {
        renderNaturalMidgroundSheet(g, 0, 0, preset, true);
    } else {
        renderGigerMidgroundSheet(g, 0, 0, preset, kind, true);
    }

    midgroundTileCache.set(kind, cv);
    return cv;
}

export class LightingPass {
    /**
     * 遠景（CaveBackdrop: 0.25x）と前景地形（1.0x）のあいだに、
     * 洞窟の上中下どこにいても奥行きを生む中景立体リブ回廊（縦横とも 0.50x 等速）と、
     * ワールド基準のゴッドレイ・浮遊ダストを重ねる。
     */
    drawAtmosphere(ctx, camX, camY, width, height, backdropKind = 'cave', nowMs = Date.now()) {
        const preset = ATMOSPHERE_PRESETS[backdropKind] || ATMOSPHERE_PRESETS.cave;
        const t = nowMs * 0.001;

        ctx.save();

        // 0) 洞窟全面を覆うオープン構造の中景立体リブ回廊（縦横とも 0.50x 等速）
        this._drawSculptedMidground(ctx, camX, camY, width, height, backdropKind, preset);

        ctx.globalCompositeOperation = 'lighter';

        // 1) 斜めに差し込むボリューメトリック光筋（縦横とも 0.34x でワールド上部から差し込む）
        const rayP = 0.34;
        const raySpacing = 360;
        const rayPx = camX * rayP;
        const rayPy = camY * rayP;
        const rayTopDrawY = camY + (-30 - rayPy);
        const rayHeight = 460;
        if (rayTopDrawY < camY + height && rayTopDrawY + rayHeight > camY) {
            const firstIdx = Math.floor((rayPx - 240) / raySpacing);
            const lastIdx = Math.ceil((rayPx + width + 240) / raySpacing);
            for (let i = firstIdx; i <= lastIdx; i++) {
                const h1 = hash01(i * 97 + 13);
                if (h1 < 0.38) continue;
                const h2 = hash01(i * 193 + 7);
                const topX = camX + (i * raySpacing - rayPx) + h2 * 120;
                const beamW = 64 + h1 * 88;
                const slant = 135 + h2 * 105;
                const pulse = 0.74 + 0.26 * Math.sin(t * (0.45 + h2 * 0.35) + i * 1.7);
                const alpha = preset.rayAlpha * pulse;

                const grad = ctx.createLinearGradient(topX, rayTopDrawY, topX + slant * 0.6, rayTopDrawY + rayHeight);
                grad.addColorStop(0, `rgba(${preset.ray}, ${alpha})`);
                grad.addColorStop(0.55, `rgba(${preset.ray}, ${alpha * 0.42})`);
                grad.addColorStop(1, `rgba(${preset.ray}, 0)`);

                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.moveTo(topX, rayTopDrawY);
                ctx.lineTo(topX + beamW, rayTopDrawY);
                ctx.lineTo(topX + beamW + slant, rayTopDrawY + rayHeight);
                ctx.lineTo(topX + slant * 0.65, rayTopDrawY + rayHeight);
                ctx.closePath();
                ctx.fill();
            }
        }

        // 2) 視差つき浮遊ダスト（2層：0.45x / 0.72x、縦横等速）
        for (let i = 0; i < preset.count; i++) {
            const layer = (i % 2 === 0) ? 0.45 : 0.72;
            const hA = hash01(i * 31 + 1);
            const hB = hash01(i * 67 + 3);
            const hC = hash01(i * 131 + 9);
            const driftX = t * (6 + hC * 12) * (i % 3 === 0 ? -1 : 1);
            const driftY = Math.sin(t * (0.6 + hA) + i) * 10 + t * (3.0 + hB * 5);

            const sx = (((hA * width - camX * layer + driftX) % width) + width) % width;
            const sy = (((hB * height - camY * layer + driftY) % height) + height) % height;
            const r = (layer > 0.55 ? 1.25 : 0.80) + hC * 0.65;
            const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * (1.2 + hB * 1.8) + i * 2.3));

            ctx.fillStyle = `rgba(${preset.dust}, ${(0.07 + layer * 0.13) * twinkle})`;
            ctx.fillRect(camX + sx - r, camY + sy - r, r * 2, r * 2);
        }

        ctx.restore();
    }

    /**
     * 縦横とも視差 0.50x で追従する「ギーガー調・オープン立体リブ回廊」を描く。
     * - ブラウザ環境: ステージごとのシームレス 2×2 タイルを drawImage 転送（1フレーム数回・超軽量）
     * - Node テスト環境: 可視セルを同一幾何で直接描画（縦横 0.50x 視差を幾何検証可能）
     */
    _drawSculptedMidground(ctx, camX, camY, width, height, backdropKind, preset) {
        const px = camX * MIDGROUND_PARALLAX;
        const py = camY * MIDGROUND_PARALLAX;

        const tile = getMidgroundVaultTile(backdropKind, preset);
        if (tile) {
            const tileW = tile.width;
            const tileH = tile.height;
            const startTx = Math.floor(px / tileW);
            const endTx = Math.floor((px + width) / tileW);
            const startTy = Math.floor(py / tileH);
            const endTy = Math.floor((py + height) / tileH);

            for (let ty = startTy; ty <= endTy; ty++) {
                const drawY = camY + (ty * tileH - py);
                for (let tx = startTx; tx <= endTx; tx++) {
                    const drawX = camX + (tx * tileW - px);
                    ctx.drawImage(tile, drawX, drawY);
                }
            }
            return;
        }

        // オフスクリーン canvas 不在時（Node テスト環境）の直接描画フォールバック（全7面共通の非周期原盤）
        const startTx = Math.floor(px / MIDGROUND_SHEET_W);
        const endTx = Math.floor((px + width) / MIDGROUND_SHEET_W);
        const startTy = Math.floor(py / MIDGROUND_SHEET_H);
        const endTy = Math.floor((py + height) / MIDGROUND_SHEET_H);
        for (let ty = startTy; ty <= endTy; ty++) {
            const originY = camY + (ty * MIDGROUND_SHEET_H - py);
            for (let tx = startTx; tx <= endTx; tx++) {
                const originX = camX + (tx * MIDGROUND_SHEET_W - px);
                if (preset.bioMorph < 0.35) {
                    renderNaturalMidgroundSheet(ctx, originX, originY, preset, false);
                } else {
                    renderGigerMidgroundSheet(ctx, originX, originY, preset, backdropKind, false);
                }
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
                // 機体背後の _drawOverdriveGlow を主役にしつつ、手前側は機体輪郭が霞まない控えめな金色ブルームに抑える
                const pulse = 0.78 + 0.22 * Math.sin(t * 24);
                stampLight(ctx, px, py, 48 * pulse, '255, 200, 60', 0.16);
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

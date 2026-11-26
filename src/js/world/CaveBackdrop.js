// ============================================
// CaveBackdrop - HoverAttack2026 多層HD-2D遠景レイヤー
// ============================================
//
// マップ生成時に遠景を1枚のオフスクリーンcanvasへ描き切り、
// 以後は毎フレーム drawImage 1回で可視矩形を転送するだけにする。
// カメラ可動範囲の FAR_BG_PARALLAX 倍しか流れないため、canvas は
// 前景のタイルキャッシュよりずっと小さくて済む。
//
// HoverAttack2026 では、従来のフラット3階調から 2020年代の HD-2D 表現へ刷新:
// - 垂直の大気遠近グラデーション＋遠方の環境光グロー
// - 2層構造の奥行き岩層（奥の霧霞シルエット＋手前の立体陰影リッジ＆鍾乳柱）
// - 面ごとの世界観アート（cave=地底鉱脈＆大空洞 / wet=バイオルミネッセンス鍾乳洞 /
//   snow=オーロラ＆透光氷柱 / fog=霧の産業サイロ＆鉄塔 / machine=巨大サイバー要塞）
// 輝度上限（前景の0.45倍以下）と決定性（game.rng非汚染）は厳格に維持する。

import {
    CANVAS_WIDTH, CANVAS_HEIGHT,
    HUD_TOP_HEIGHT, HUD_BOTTOM_HEIGHT,
    FAR_BG_PARALLAX,
    FOG_COLOR,
} from '../utils/Constants.js';
import { lerpColor, withAlpha } from '../utils/color.js';

function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

// --- 遠景の階調（前景のシルエットと競合しないよう輝度上限を守る） ---
const VOID_DARKEN = 0.90;       // 空洞: パレット色を黒へ寄せる割合
const ROCK_DARK_DARKEN = 0.82;  // 岩の陰
const ROCK_LIGHT_DARKEN = 0.72; // 岩の上端ハイライト

const BACKDROP_TINT = {
    cave: null,
    wet: { to: '#0A2A40', k: 0.25 },      // 湿った岩: 青黒へ
    snow: { to: '#BFD4E6', k: 0.04 },     // 雪: 青白く、ほんの少し明るく
    fog: { to: FOG_COLOR, k: 0.06 },      // 霧: コントラストを落とす
    machine: { to: '#20242C', k: 0.20 },  // 機械: 無彩色の暗いグレーへ
};

/**
 * ステージパレット色から遠景の3階調を導出する。
 * @param {string} paletteFill ステージパレットの fill 色 (#rrggbb)
 * @param {string} [backdrop] 'cave' | 'wet' | 'snow' | 'fog' | 'machine'
 * @returns {{voidColor:string, rockDark:string, rockLight:string}}
 */
export function backdropColors(paletteFill, backdrop = 'cave') {
    const base = {
        voidColor: lerpColor(paletteFill, '#000000', VOID_DARKEN),
        rockDark: lerpColor(paletteFill, '#000000', ROCK_DARK_DARKEN),
        rockLight: lerpColor(paletteFill, '#000000', ROCK_LIGHT_DARKEN),
    };
    const tint = BACKDROP_TINT[backdrop];
    if (!tint) return base;
    return {
        voidColor: lerpColor(base.voidColor, tint.to, tint.k),
        rockDark: lerpColor(base.rockDark, tint.to, tint.k),
        rockLight: lerpColor(base.rockLight, tint.to, tint.k),
    };
}

// --- 遠景の形状パラメータ ---
const BAND_SPACING = 250;
const BAND_THICKNESS_MIN = 72;
const BAND_THICKNESS_RANGE = 88;
const SEGMENT_WIDTH = 96;
const EDGE_JITTER = 36;
const HIGHLIGHT_THICKNESS = 14;

const SPIKE_CHANCE = 0.48;
const SPIKE_HALF_WIDTH = 22;
const SPIKE_HALF_WIDTH_SNOW = 9;
const SPIKE_LENGTH_MIN = 38;
const SPIKE_LENGTH_RANGE = 96;

/** 環境ごとのアクセント発光色（微弱アルファで重ねるため前景と競合しない） */
const AMBIENT_ACCENTS = {
    cave: { top: '#14223B', bottom: '#26140C', glow: '#4AA8FF', crystal: '#E69A52' },
    wet: { top: '#051E32', bottom: '#03121E', glow: '#2AE8D8', crystal: '#36C8FF' },
    snow: { top: '#0B1E38', bottom: '#112A48', glow: '#78E4FF', crystal: '#C4F0FF' },
    fog: { top: '#181E2A', bottom: '#232834', glow: '#C8D6EA', crystal: '#FFAE4C' },
    machine: { top: '#091022', bottom: '#12182B', glow: '#38B6FF', crystal: '#FF9838' },
};

export class CaveBackdrop {
    /**
     * @param {number} mapWidth   マップ全体の幅 (px)
     * @param {number} mapHeight  マップ全体の高さ (px)
     * @param {string} paletteFill ステージパレットの fill 色 (#rrggbb)
     * @param {SeededRNG} rng     マップ生成から派生させた乱数源
     * @param {string} [backdrop] 'cave' | 'wet' | 'snow' | 'fog' | 'machine'
     */
    constructor(mapWidth, mapHeight, paletteFill, rng, backdrop = 'cave') {
        this.camXMin = 0;
        this.camXMax = mapWidth - CANVAS_WIDTH;
        this.camYMin = -HUD_TOP_HEIGHT;
        this.camYMax = mapHeight - CANVAS_HEIGHT + HUD_BOTTOM_HEIGHT;

        this.width = Math.floor((this.camXMax - this.camXMin) * FAR_BG_PARALLAX) + CANVAS_WIDTH;
        this.height = Math.floor((this.camYMax - this.camYMin) * FAR_BG_PARALLAX) + CANVAS_HEIGHT;

        this.paletteFill = paletteFill;
        this.backdrop = backdrop;

        this.canvas = document.createElement('canvas');
        this.canvas.width = this.width;
        this.canvas.height = this.height;

        this._generate(this.canvas.getContext('2d'), paletteFill, rng);
    }

    /**
     * 2026年版 HD-2D 遠景をオフスクリーンへ描き切る。
     * @param {CanvasRenderingContext2D} ctx
     * @param {string} paletteFill
     * @param {SeededRNG} rng
     */
    _generate(ctx, paletteFill, rng) {
        const W = this.width;
        const H = this.height;

        this.colors = backdropColors(paletteFill, this.backdrop);
        const { voidColor, rockDark, rockLight } = this.colors;
        const accent = AMBIENT_ACCENTS[this.backdrop] || AMBIENT_ACCENTS.cave;

        // 1) 深層大気グラデーション空洞
        ctx.fillStyle = voidColor;
        ctx.fillRect(0, 0, W, H);
        if (typeof ctx.createLinearGradient === 'function') {
            const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
            skyGrad.addColorStop(0.0, withAlpha(lerpColor(voidColor, accent.top, 0.42), 0.85));
            skyGrad.addColorStop(0.5, withAlpha(voidColor, 0.20));
            skyGrad.addColorStop(1.0, withAlpha(lerpColor(voidColor, accent.bottom, 0.48), 0.90));
            ctx.fillStyle = skyGrad;
            ctx.fillRect(0, 0, W, H);
        }

        // 2) 最遠景の環境光・オーロラ・大空洞アーチ
        this._drawDeepAtmosphere(ctx, rng, W, H, accent);

        // 3) 遠方の縦岩柱・巨大鍾乳柱（奥のシルエット層）
        this._drawFarPillars(ctx, rng, W, H, voidColor, rockDark);

        // 4) backdrop ごとの奥側アーキテクチャ（霧の工場シルエット／要塞巨大リアクター）
        if (this.backdrop === 'fog') this._drawFogIndustry(ctx, rng, W, H, accent);
        if (this.backdrop === 'machine') this._drawMachineMegastructure(ctx, rng, W, H, accent);

        // 5) 多層岩バンド（奥の遠層シルエット → 手前の立体地層＆リムライト＆鍾乳石/氷柱）
        const bandCount = Math.max(1, Math.round(H / BAND_SPACING));
        const farRock = lerpColor(voidColor, rockDark, 0.52);
        for (let b = 0; b < bandCount; b++) {
            const farY = ((b + 0.18) / bandCount) * H;
            this._drawFarRockRidge(ctx, rng, farY, farRock, accent);
        }
        for (let b = 0; b < bandCount; b++) {
            const centerY = ((b + 0.5) / bandCount) * H;
            this._drawRockBand(ctx, rng, centerY, rockDark, rockLight, this.backdrop, accent);
        }

        // 6) backdrop ごとの前景寄り遠景装飾
        if (this.backdrop === 'cave') this._drawCaveCrystals(ctx, rng, W, H, accent);
        if (this.backdrop === 'wet') this._drawWetDecor(ctx, rng, W, H, accent);
        if (this.backdrop === 'snow') this._drawSnowDecor(ctx, rng, W, H, accent);
        if (this.backdrop === 'machine') this._drawMachineDecor(ctx, rng, W, H, bandCount, accent);
    }

    /** 最遠景の大気グロー（雪面はオーロラカーテン、その他は遠方からの淡い地熱／天窓光） */
    _drawDeepAtmosphere(ctx, rng, W, H, accent) {
        if (typeof ctx.createRadialGradient !== 'function') return;

        const glowCount = Math.max(2, Math.round(W / 460));
        for (let i = 0; i < glowCount; i++) {
            const gx = (i + 0.25 + rng.next() * 0.5) * (W / glowCount);
            const gy = H * (0.18 + rng.next() * 0.58);
            const radius = 160 + rng.next() * 190;
            const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
            const alpha = this.backdrop === 'snow' ? 0.14 : 0.10;
            grad.addColorStop(0, withAlpha(accent.glow, alpha));
            grad.addColorStop(0.5, withAlpha(accent.glow, alpha * 0.32));
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(gx - radius, gy - radius, radius * 2, radius * 2);
        }

        // 雪面: 洞窟天窓から透けるオーロラ風の光のカーテン
        if (this.backdrop === 'snow' && typeof ctx.createLinearGradient === 'function') {
            for (let i = 0; i < 3; i++) {
                const bx = (i + 0.2) * (W / 3) + rng.next() * 90;
                const bw = 140 + rng.next() * 120;
                const g = ctx.createLinearGradient(bx, 0, bx + 90, H * 0.58);
                g.addColorStop(0, 'rgba(90, 235, 255, 0.0)');
                g.addColorStop(0.35, 'rgba(80, 220, 255, 0.11)');
                g.addColorStop(0.65, 'rgba(130, 150, 255, 0.07)');
                g.addColorStop(1, 'rgba(80, 180, 255, 0.0)');
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.moveTo(bx, 0);
                ctx.lineTo(bx + bw, 0);
                ctx.lineTo(bx + bw + 80, H * 0.62);
                ctx.lineTo(bx + 40, H * 0.62);
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    /** 最奥にそびえる巨大な洞窟石柱シルエット（空洞に縦の奥行きを作る） */
    _drawFarPillars(ctx, rng, W, H, voidColor, rockDark) {
        const pillarColor = lerpColor(voidColor, rockDark, 0.55);
        const rimColor = lerpColor(rockDark, '#7EB8FF', 0.10);
        const step = 280;

        for (let x = 60; x < W - 40; x += step) {
            if (rng.next() < 0.35) continue;
            const px = x + (rng.next() - 0.5) * 90;
            const topW = 36 + rng.next() * 52;
            const waistW = topW * (0.48 + rng.next() * 0.22);
            const botW = topW * (0.95 + rng.next() * 0.35);
            const midY = H * (0.35 + rng.next() * 0.30);

            ctx.fillStyle = pillarColor;
            ctx.beginPath();
            ctx.moveTo(px - topW / 2, 0);
            ctx.lineTo(px + topW / 2, 0);
            ctx.lineTo(px + waistW / 2, midY);
            ctx.lineTo(px + botW / 2, H);
            ctx.lineTo(px - botW / 2, H);
            ctx.lineTo(px - waistW / 2, midY);
            ctx.closePath();
            ctx.fill();

            // 左側エッジにほんのり環境光リム
            ctx.fillStyle = withAlpha(rimColor, 0.22);
            ctx.beginPath();
            ctx.moveTo(px - topW / 2, 0);
            ctx.lineTo(px - topW / 2 + 5, 0);
            ctx.lineTo(px - waistW / 2 + 4, midY);
            ctx.lineTo(px - botW / 2 + 6, H);
            ctx.lineTo(px - botW / 2, H);
            ctx.lineTo(px - waistW / 2, midY);
            ctx.closePath();
            ctx.fill();
        }
    }

    /** 最奥の霞んだ遠層岩稜（近層岩バンドの背後に重ねて立体奥行きを増す） */
    _drawFarRockRidge(ctx, rng, centerY, farRock, accent) {
        const segW = SEGMENT_WIDTH * 1.5;
        const segCount = Math.ceil(this.width / segW) + 1;
        const thickness = 56 + rng.next() * 54;
        const top = [];
        const bottom = [];
        for (let i = 0; i < segCount; i++) {
            top.push(centerY - thickness * 0.5 + (rng.next() - 0.5) * 44);
            bottom.push(centerY + thickness * 0.5 + (rng.next() - 0.5) * 30);
        }
        ctx.fillStyle = farRock;
        ctx.beginPath();
        ctx.moveTo(0, top[0]);
        for (let i = 1; i < segCount; i++) ctx.lineTo(i * segW, top[i]);
        for (let i = segCount - 1; i >= 0; i--) ctx.lineTo(i * segW, bottom[i]);
        ctx.closePath();
        ctx.fill();

        // 遠層の薄い大気リムエッジ
        ctx.strokeStyle = withAlpha(accent.glow, 0.08);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, top[0]);
        for (let i = 1; i < segCount; i++) ctx.lineTo(i * segW, top[i]);
        ctx.stroke();
    }

    /**
     * 岩の層を1枚描く。立体グラデーション・地層ストライプ・亀裂・上端リムハイライト・鍾乳石/氷柱。
     */
    _drawRockBand(ctx, rng, centerY, rockDark, rockLight, style = 'cave', accent = AMBIENT_ACCENTS.cave) {
        const isSnow = style === 'snow';
        const spikeHalfWidth = isSnow ? SPIKE_HALF_WIDTH_SNOW : SPIKE_HALF_WIDTH;
        const highlightColor = isSnow ? lerpColor(rockLight, '#FFFFFF', 0.06) : rockLight;
        const segCount = Math.ceil(this.width / SEGMENT_WIDTH) + 1;
        const thickness = BAND_THICKNESS_MIN + rng.next() * BAND_THICKNESS_RANGE;

        const top = [];
        const bottom = [];
        for (let i = 0; i < segCount; i++) {
            top.push(centerY - thickness / 2 + (rng.next() - 0.5) * EDGE_JITTER);
            bottom.push(centerY + thickness / 2 + (rng.next() - 0.5) * EDGE_JITTER);
        }

        const spikes = [];
        for (let i = 0; i < segCount - 1; i++) {
            spikes.push(rng.next() < SPIKE_CHANCE
                ? SPIKE_LENGTH_MIN + rng.next() * SPIKE_LENGTH_RANGE
                : 0);
        }

        // 岩本体パスを組み立て
        const traceBand = () => {
            ctx.beginPath();
            ctx.moveTo(0, top[0]);
            for (let i = 1; i < segCount; i++) ctx.lineTo(i * SEGMENT_WIDTH, top[i]);
            ctx.lineTo((segCount - 1) * SEGMENT_WIDTH, bottom[segCount - 1]);
            for (let i = segCount - 2; i >= 0; i--) {
                const len = spikes[i];
                if (len > 0) {
                    const midX = (i + 0.5) * SEGMENT_WIDTH;
                    const baseY = (bottom[i] + bottom[i + 1]) / 2;
                    ctx.lineTo(midX + spikeHalfWidth, baseY);
                    ctx.lineTo(midX, baseY + len);
                    ctx.lineTo(midX - spikeHalfWidth, baseY);
                }
                ctx.lineTo(i * SEGMENT_WIDTH, bottom[i]);
            }
            ctx.closePath();
        };

        // ベース塗り（単色ベース → 立体グラデーション重ね）
        ctx.fillStyle = rockDark;
        traceBand();
        ctx.fill();

        if (typeof ctx.createLinearGradient === 'function') {
            const bandGrad = ctx.createLinearGradient(0, centerY - thickness, 0, centerY + thickness + 60);
            bandGrad.addColorStop(0.0, withAlpha(rockLight, 0.35));
            bandGrad.addColorStop(0.45, 'rgba(0,0,0,0)');
            bandGrad.addColorStop(1.0, 'rgba(0, 4, 12, 0.42)');
            ctx.fillStyle = bandGrad;
            traceBand();
            ctx.fill();
        }

        // 上端のハイライト帯
        ctx.fillStyle = highlightColor;
        ctx.beginPath();
        ctx.moveTo(0, top[0]);
        for (let i = 1; i < segCount; i++) ctx.lineTo(i * SEGMENT_WIDTH, top[i]);
        for (let i = segCount - 1; i >= 0; i--) {
            ctx.lineTo(i * SEGMENT_WIDTH, top[i] + HIGHLIGHT_THICKNESS);
        }
        ctx.closePath();
        ctx.fill();

        // 2026 HD-2D リッジ光エッジ（上端の薄い大気リムライン）
        ctx.strokeStyle = withAlpha(accent.glow, isSnow ? 0.24 : 0.14);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, top[0] + 1);
        for (let i = 1; i < segCount; i++) ctx.lineTo(i * SEGMENT_WIDTH, top[i] + 1);
        ctx.stroke();

        // 岩層内部の水平地層ストライプ＆斜め岩盤クラック（単調さを解消）
        ctx.strokeStyle = 'rgba(0, 4, 12, 0.26)';
        ctx.lineWidth = 2;
        for (let s = 1; s <= 2; s++) {
            const ratio = s / 3;
            ctx.beginPath();
            for (let i = 0; i < segCount; i++) {
                const sy = top[i] + (bottom[i] - top[i]) * ratio;
                if (i === 0) ctx.moveTo(0, sy);
                else ctx.lineTo(i * SEGMENT_WIDTH, sy);
            }
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.lineWidth = 1;
        for (let i = 1; i < segCount - 1; i += 2) {
            const cx = i * SEGMENT_WIDTH + (rng.next() - 0.5) * 40;
            const y0 = top[i] + 16;
            const y1 = bottom[i] - 8;
            ctx.beginPath();
            ctx.moveTo(cx, y0);
            ctx.lineTo(cx + (rng.next() - 0.5) * 28, (y0 + y1) * 0.5);
            ctx.lineTo(cx + (rng.next() - 0.5) * 22, y1);
            ctx.stroke();
        }

        // 氷柱の透光ハイライト（snow 面のみ）
        if (isSnow) {
            ctx.fillStyle = 'rgba(175, 232, 255, 0.14)';
            for (let i = 0; i < segCount - 1; i++) {
                const len = spikes[i];
                if (len <= 0) continue;
                const midX = (i + 0.5) * SEGMENT_WIDTH;
                const baseY = (bottom[i] + bottom[i + 1]) / 2;
                ctx.beginPath();
                ctx.moveTo(midX - spikeHalfWidth * 0.4, baseY);
                ctx.lineTo(midX, baseY + len * 0.9);
                ctx.lineTo(midX + 1, baseY);
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    /** 洞窟（1〜3面）: 遠方岩壁に点在する淡い鉱脈クリスタルと地熱の微光 */
    _drawCaveCrystals(ctx, rng, W, H, accent) {
        const count = Math.max(8, Math.round(W / 120));
        for (let i = 0; i < count; i++) {
            const cx = rng.next() * W;
            const cy = H * 0.15 + rng.next() * H * 0.72;
            const h = 8 + rng.next() * 14;
            const w = 3 + rng.next() * 4;
            const color = (i % 3 === 0) ? accent.glow : accent.crystal;

            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, h * 2.2);
                g.addColorStop(0, withAlpha(color, 0.16));
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.fillRect(cx - h * 2.2, cy - h * 2.2, h * 4.4, h * 4.4);
            }

            ctx.fillStyle = withAlpha(color, 0.28);
            ctx.beginPath();
            ctx.moveTo(cx, cy - h);
            ctx.lineTo(cx + w, cy);
            ctx.lineTo(cx, cy + h * 0.35);
            ctx.lineTo(cx - w, cy);
            ctx.closePath();
            ctx.fill();
        }
    }

    /** 湿った岩（4面・地底湖）: 深水帯・光の滴り筋・バイオルミネッセンス胞子・水面シマー */
    _drawWetDecor(ctx, rng, W, H, accent) {
        ctx.fillStyle = lerpColor(this.colors.voidColor, '#000000', 0.5);
        ctx.fillRect(0, H * 0.8, W, H * 0.2);

        // 下部水面シマー反射帯
        if (typeof ctx.createLinearGradient === 'function') {
            const waterGlow = ctx.createLinearGradient(0, H * 0.78, 0, H);
            waterGlow.addColorStop(0, 'rgba(42, 232, 216, 0.14)');
            waterGlow.addColorStop(0.3, 'rgba(20, 120, 175, 0.08)');
            waterGlow.addColorStop(1, 'rgba(2, 10, 22, 0.35)');
            ctx.fillStyle = waterGlow;
            ctx.fillRect(0, H * 0.78, W, H * 0.22);
        }

        // 滴りの筋
        ctx.fillStyle = lerpColor(this.colors.rockLight, '#3A6A90', 0.27);
        for (let x = 0; x < W; x += 84) {
            if (rng.next() < 0.45) continue;
            const dx = x + rng.next() * 54;
            const dy = H * 0.25 + rng.next() * H * 0.45;
            const len = 32 + rng.next() * 84;
            ctx.fillRect(dx, dy, 3, len);
            ctx.fillStyle = withAlpha(accent.glow, 0.26);
            ctx.fillRect(dx, dy + len - 6, 3, 6);
            ctx.fillStyle = lerpColor(this.colors.rockLight, '#3A6A90', 0.27);
        }

        // バイオルミネッセンス発光苔クラスター＆遠景の古代シダシルエット
        const fernColor = lerpColor(this.colors.voidColor, this.colors.rockDark, 0.72);
        for (let x = 25; x < W; x += 115) {
            if (rng.next() < 0.32) continue;
            const fx = x + rng.next() * 55;
            const fy = H * (0.76 + rng.next() * 0.08);
            const fh = 28 + rng.next() * 34;
            const fw = 16 + rng.next() * 18;
            ctx.fillStyle = fernColor;
            ctx.beginPath();
            ctx.moveTo(fx - 2, fy + 10);
            ctx.lineTo(fx, fy - fh);
            ctx.lineTo(fx + 2, fy + 10);
            ctx.closePath();
            ctx.fill();
            // 扇状に開く古代シダの葉シルエット
            for (const side of [-1, 1]) {
                for (let k = 0; k < 3; k++) {
                    const yBase = fy - fh * (0.35 + k * 0.24);
                    const reach = fw * (1.0 - k * 0.22);
                    ctx.beginPath();
                    ctx.moveTo(fx, yBase);
                    ctx.lineTo(fx + side * reach * 0.65, yBase - 6);
                    ctx.lineTo(fx + side * reach, yBase + 4);
                    ctx.lineTo(fx + side * reach * 0.45, yBase + 3);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        }
        for (let x = 40; x < W; x += 130) {
            if (rng.next() < 0.4) continue;
            const bx = x + rng.next() * 70;
            const by = H * 0.2 + rng.next() * H * 0.55;
            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(bx, by, 0, bx, by, 26);
                g.addColorStop(0, withAlpha(accent.glow, 0.22));
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.fillRect(bx - 26, by - 26, 52, 52);
            }
            ctx.fillStyle = withAlpha(accent.glow, 0.42);
            ctx.fillRect(bx - 2, by - 2, 4, 4);
        }
    }

    /** 雪と氷（5面）: 遠景の針葉樹林シルエット・氷結晶スパークル＆下部の冷気霧帯 */
    _drawSnowDecor(ctx, rng, W, H, accent) {
        // 遠景の雪をかぶった針葉樹林シルエット（下層に奥行きを作る）
        const treeColor = lerpColor(this.colors.voidColor, this.colors.rockDark, 0.68);
        for (let x = 10; x < W; x += 68) {
            if (rng.next() < 0.28) continue;
            const tx = x + rng.next() * 40;
            const th = 42 + rng.next() * 58;
            const tw = 16 + rng.next() * 16;
            const baseY = H;
            ctx.fillStyle = treeColor;
            for (let tier = 0; tier < 3; tier++) {
                const ty = baseY - th * (0.42 + tier * 0.26);
                const thTier = th * 0.38;
                const hw = tw * (1 - tier * 0.24);
                ctx.beginPath();
                ctx.moveTo(tx, ty - thTier);
                ctx.lineTo(tx + hw, ty + thTier * 0.2);
                ctx.lineTo(tx - hw, ty + thTier * 0.2);
                ctx.closePath();
                ctx.fill();
            }
            // 樹冠上辺の淡い雪リム
            ctx.strokeStyle = withAlpha(accent.crystal, 0.14);
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(tx - tw * 0.45, baseY - th * 0.78);
            ctx.lineTo(tx, baseY - th * 1.04);
            ctx.lineTo(tx + tw * 0.45, baseY - th * 0.78);
            ctx.stroke();
        }

        if (typeof ctx.createLinearGradient === 'function') {
            const mist = ctx.createLinearGradient(0, H * 0.72, 0, H);
            mist.addColorStop(0, 'rgba(140, 210, 255, 0)');
            mist.addColorStop(1, 'rgba(130, 195, 240, 0.16)');
            ctx.fillStyle = mist;
            ctx.fillRect(0, H * 0.72, W, H * 0.28);
        }
        for (let i = 0; i < Math.round(W / 95); i++) {
            const sx = rng.next() * W;
            const sy = rng.next() * H * 0.85;
            const r = 4 + rng.next() * 7;
            ctx.strokeStyle = withAlpha(accent.crystal, 0.18);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(sx - r, sy); ctx.lineTo(sx + r, sy);
            ctx.moveTo(sx, sy - r); ctx.lineTo(sx, sy + r);
            ctx.stroke();
        }
    }

    /** 霧の工場地帯（6面）: 霞んだ遠景サイロ・ノコギリ屋根工場棟・蒸気煙突・トラス鉄塔・航空障害灯 */
    _drawFogIndustry(ctx, rng, W, H, accent) {
        // 6面 Cafe Noir (#4B3621) の前景輝度 0.45倍上限（約25）に収めるため低輝度に抑える
        const siloColor = lerpColor(this.colors.voidColor, '#161A22', 0.42);
        const strutColor = lerpColor(this.colors.voidColor, '#1C212C', 0.38);

        for (let x = 30; x < W; x += 195) {
            const kind = rng.next();
            const bx = x + rng.next() * 55;
            if (kind < 0.38) {
                // 巨大サイロ＋上部ドーム＋連絡配管＋航空障害灯
                const w = 54 + rng.next() * 44;
                const h = 180 + rng.next() * 190;
                const topY = H - h;
                ctx.fillStyle = siloColor;
                ctx.fillRect(bx, topY, w, h);
                // 上部ドームシルエット
                ctx.beginPath();
                ctx.arc(bx + w * 0.5, topY, w * 0.46, Math.PI, 0);
                ctx.closePath();
                ctx.fill();
                // 側面ハイライトリム＆横バンド
                ctx.fillStyle = withAlpha('#8FA4BF', 0.14);
                ctx.fillRect(bx, topY, 4, h);
                ctx.fillStyle = withAlpha('#8FA4BF', 0.08);
                for (let ry = topY + 28; ry < H - 20; ry += 42) {
                    ctx.fillRect(bx, ry, w, 2);
                }
                // 航空障害灯
                ctx.fillStyle = withAlpha(accent.crystal, 0.55);
                ctx.fillRect(bx + w * 0.5 - 2, topY - w * 0.46 - 4, 4, 4);
                if (typeof ctx.createRadialGradient === 'function') {
                    const ly = topY - w * 0.46 - 2;
                    const g = ctx.createRadialGradient(bx + w * 0.5, ly, 0, bx + w * 0.5, ly, 18);
                    g.addColorStop(0, withAlpha(accent.crystal, 0.25));
                    g.addColorStop(1, 'rgba(0,0,0,0)');
                    ctx.fillStyle = g;
                    ctx.fillRect(bx + w * 0.5 - 18, ly - 18, 36, 36);
                }
            } else if (kind < 0.72) {
                // ノコギリ屋根の工場棟＋高煙突＋上昇蒸気プルーム
                const bays = 3 + Math.floor(rng.next() * 2);
                const bayW = 28 + rng.next() * 12;
                const totalW = bays * bayW;
                const h = 110 + rng.next() * 110;
                const topY = H - h;
                ctx.fillStyle = siloColor;
                ctx.fillRect(bx, topY, totalW, h);
                for (let b = 0; b < bays; b++) {
                    const rx = bx + b * bayW;
                    ctx.beginPath();
                    ctx.moveTo(rx, topY);
                    ctx.lineTo(rx + bayW * 0.72, topY - 18);
                    ctx.lineTo(rx + bayW, topY);
                    ctx.closePath();
                    ctx.fill();
                    // 天窓の淡い工業灯
                    ctx.fillStyle = withAlpha(accent.crystal, 0.14);
                    ctx.fillRect(rx + 6, topY + 14, bayW - 12, 4);
                    ctx.fillStyle = siloColor;
                }
                // 煙突＋淡い蒸気プルーム
                const stackX = bx + totalW - 18;
                const stackH = 65 + rng.next() * 55;
                ctx.fillStyle = siloColor;
                ctx.fillRect(stackX, topY - stackH, 10, stackH);
                if (typeof ctx.createRadialGradient === 'function') {
                    for (let p = 0; p < 3; p++) {
                        const px = stackX + 8 + p * 16;
                        const py = topY - stackH - 10 - p * 14;
                        const pr = 18 + p * 12;
                        const sg = ctx.createRadialGradient(px, py, 2, px, py, pr);
                        sg.addColorStop(0, `rgba(180, 195, 215, ${0.12 - p * 0.03})`);
                        sg.addColorStop(1, 'rgba(180, 195, 215, 0)');
                        ctx.fillStyle = sg;
                        ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
                    }
                }
            } else {
                // トラス鉄塔シルエット
                const topY = H * (0.28 + rng.next() * 0.25);
                const wTop = 18;
                const wBot = 58;
                ctx.strokeStyle = strutColor;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(bx - wTop / 2, topY); ctx.lineTo(bx - wBot / 2, H);
                ctx.moveTo(bx + wTop / 2, topY); ctx.lineTo(bx + wBot / 2, H);
                const steps = 6;
                for (let s = 0; s < steps; s++) {
                    const t0 = s / steps;
                    const t1 = (s + 1) / steps;
                    const y0 = topY + (H - topY) * t0;
                    const y1 = topY + (H - topY) * t1;
                    const hw0 = (wTop + (wBot - wTop) * t0) / 2;
                    const hw1 = (wTop + (wBot - wTop) * t1) / 2;
                    ctx.moveTo(bx - hw0, y0); ctx.lineTo(bx + hw1, y1);
                    ctx.moveTo(bx + hw0, y0); ctx.lineTo(bx - hw1, y1);
                }
                ctx.stroke();
            }
        }
    }

    /** サイバー要塞（7面）: 最奥の巨大サーキュラーリアクター＆縦構造トラス */
    _drawMachineMegastructure(ctx, rng, W, H, accent) {
        const ringCount = Math.max(2, Math.round(W / 540));
        for (let i = 0; i < ringCount; i++) {
            const cx = (i + 0.5) * (W / ringCount) + (rng.next() - 0.5) * 90;
            const cy = H * (0.32 + rng.next() * 0.36);
            const r = 82 + rng.next() * 64;

            ctx.strokeStyle = 'rgba(34, 48, 74, 0.55)';
            ctx.lineWidth = 10;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = withAlpha(accent.glow, 0.20);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(cx, cy, r - 12, 0, Math.PI * 2);
            ctx.stroke();

            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.85);
                g.addColorStop(0, withAlpha(accent.glow, 0.14));
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
            }
        }
    }

    /** 洞窟を改造した要塞（7面）: 立体配管・隔壁パネル・斜めトラス桁・シアン/アンバーLED */
    _drawMachineDecor(ctx, rng, W, H, bandCount, accent) {
        const steel = '#1A1E24';
        const steelDark = '#111418';
        const lamp = '#251C0C';
        for (let b = 0; b < bandCount - 1; b++) {
            const gapY = ((b + 1) / bandCount) * H;
            // 配管: 太さ12 + 上辺ハイライト＋継ぎ手
            ctx.fillStyle = steel;
            ctx.fillRect(0, gapY - 6, W, 12);
            ctx.fillStyle = withAlpha(accent.glow, 0.14);
            ctx.fillRect(0, gapY - 6, W, 1.5);
            ctx.fillStyle = steelDark;
            for (let x = 0; x < W; x += 96) ctx.fillRect(x, gapY - 9, 8, 18);

            // 隔壁パネル（面取り枠＋スリット光）
            for (let x = 0; x < W; x += 192) {
                if (rng.next() < 0.45) continue;
                ctx.fillStyle = steelDark;
                ctx.fillRect(x + 20, gapY + 14, 120, 42);
                ctx.fillStyle = steel;
                ctx.fillRect(x + 24, gapY + 18, 112, 34);
                ctx.fillStyle = withAlpha(accent.glow, 0.22);
                ctx.fillRect(x + 30, gapY + 22, 26, 2);
                ctx.fillStyle = withAlpha(accent.crystal, 0.24);
                ctx.fillRect(x + 122, gapY + 42, 6, 3);
            }

            // 桁: 縦柱＋斜めブレース
            ctx.fillStyle = steel;
            for (let x = 48; x < W; x += 256) {
                ctx.fillRect(x, gapY - 64, 10, 128);
                ctx.fillStyle = withAlpha('#8AB8E8', 0.14);
                ctx.fillRect(x, gapY - 64, 2, 128);
                ctx.fillStyle = steel;
            }

            // ランプ列＋ソフト発光点
            for (let x = 32; x < W; x += 64) {
                ctx.fillStyle = lamp;
                ctx.fillRect(x, gapY - 20, 4, 4);
                ctx.fillStyle = (x % 128 === 32)
                    ? withAlpha(accent.glow, 0.36)
                    : withAlpha(accent.crystal, 0.34);
                ctx.fillRect(x + 1, gapY - 19, 2, 2);
            }
        }
    }

    /** カメラX → 転送元X (整数, canvas内に収まるようクランプ) */
    sourceX(camX) {
        const raw = Math.floor((camX - this.camXMin) * FAR_BG_PARALLAX);
        return clamp(raw, 0, this.width - CANVAS_WIDTH);
    }

    /** カメラY → 転送元Y (整数, canvas内に収まるようクランプ) */
    sourceY(camY) {
        const raw = Math.floor((camY - this.camYMin) * FAR_BG_PARALLAX);
        return clamp(raw, 0, this.height - CANVAS_HEIGHT);
    }

    /**
     * 遠景の可視矩形をブロック転送する。
     * ctx は translate(-camX, -camY) 済みのため、転送先はワールド座標を指定する。
     */
    draw(ctx, camX, camY) {
        ctx.drawImage(
            this.canvas,
            this.sourceX(camX), this.sourceY(camY), CANVAS_WIDTH, CANVAS_HEIGHT,
            camX, camY, CANVAS_WIDTH, CANVAS_HEIGHT
        );
    }
}

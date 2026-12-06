// ============================================
// CaveBackdrop - HoverAttack2026 全7ステージ別 立体リブ回廊・遠景レイヤー（視差 0.25x）
// ============================================
//
// H.R. ギーガー調＆クラシックSTG（R-Type / スーパーメトロイド）の立体曲面リブ回廊をベースに、
// 洞窟の上・中・下どこにいても確かな3Dの立体感と奥行きが途切れない遠景を
// マップ生成時に1枚のオフスクリーンcanvasへ描き切る（毎フレーム drawImage 1回）。
//
// 遠景（ここ・0.25x）と中景（LightingPass・0.50x）のクリーンな2層構成で、
// 前景とのギャップが出ないよう過度な描き込みを抑え、全不透明色を前景輝度 0.45 倍以下に保つ
// （globalAlpha 未使用・game.rng 非汚染）。

import {
    CANVAS_WIDTH, CANVAS_HEIGHT,
    HUD_TOP_HEIGHT, HUD_BOTTOM_HEIGHT,
    FAR_BG_PARALLAX,
    FOG_COLOR,
} from '../utils/Constants.js';
import { lerpColor, withAlpha } from '../utils/color.js';
import { renderSculptedCavernBackdrop } from './backdrop/stageThemes.js';

function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

// --- 遠景の階調（前景のシルエットと競合しないよう低輝度ロートーンへしっかり落とす） ---
export const VOID_DARKEN = 0.92;       // 空洞: パレット色を黒へ寄せる割合
export const ROCK_DARK_DARKEN = 0.85;  // 岩の陰
export const ROCK_LIGHT_DARKEN = 0.77; // 岩の曲面ハイライト

const BACKDROP_TINT = {
    cave: null,
    wet: { to: '#0A2A40', k: 0.25 },      // 湿った岩: 青黒へ
    snow: { to: '#BFD4E6', k: 0.04 },     // 雪: 青白く、ほんの少し明るく
    fog: { to: FOG_COLOR, k: 0.06 },      // 霧: コントラストを落とす
    machine: { to: '#20242C', k: 0.20 },  // 機械: 無彩色の暗いグレーへ
};

/** ステージパレット色と backdrop から 7 面固有の視覚テーマを導出する。 */
export function resolveStageTheme(paletteFill, backdrop = 'cave') {
    if (backdrop !== 'cave') return backdrop;
    const hex = String(paletteFill || '').toUpperCase();
    if (hex === '#A0522D') return 'cave_orb';   // Stage 2: Sienna
    if (hex === '#B8860B') return 'cave_town';  // Stage 3: DarkGoldenrod
    return 'cave_mine';                         // Stage 1: Brown
}

/** ステージパレット色から遠景の3階調を導出する。 */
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

/** 7 ステージ別の環境アクセント色（極淡アルファで重ねるため前景の視認性を損なわない） */
export const AMBIENT_ACCENTS = {
    cave_mine: { top: '#1A130D', bottom: '#2B150B', glow: '#D98E4A', crystal: '#E6A052', ray: '#B87842' },
    cave_orb:  { top: '#1E1118', bottom: '#30130E', glow: '#A86BE8', crystal: '#E86A3C', ray: '#C87058' },
    cave_town: { top: '#1E180B', bottom: '#261A0A', glow: '#E6B458', crystal: '#DF9A42', ray: '#C89E4A' },
    wet:       { top: '#051E32', bottom: '#03121E', glow: '#2AE8D8', crystal: '#36C8FF', ray: '#38D6C8' },
    snow:      { top: '#0B1E38', bottom: '#112A48', glow: '#78E4FF', crystal: '#C4F0FF', ray: '#8CE2FF' },
    fog:       { top: '#161B24', bottom: '#1F232C', glow: '#B8C8DC', crystal: '#E59A46', ray: '#A8B6C8' },
    machine:   { top: '#091022', bottom: '#12182B', glow: '#38B6FF', crystal: '#EE9038', ray: '#48A6F0' },
};

export class CaveBackdrop {
    constructor(mapWidth, mapHeight, paletteFill, rng, backdrop = 'cave') {
        this.camXMin = 0;
        this.camXMax = mapWidth - CANVAS_WIDTH;
        this.camYMin = -HUD_TOP_HEIGHT;
        this.camYMax = mapHeight - CANVAS_HEIGHT + HUD_BOTTOM_HEIGHT;

        this.width = Math.floor((this.camXMax - this.camXMin) * FAR_BG_PARALLAX) + CANVAS_WIDTH;
        this.height = Math.floor((this.camYMax - this.camYMin) * FAR_BG_PARALLAX) + CANVAS_HEIGHT;

        this.paletteFill = paletteFill;
        this.backdrop = backdrop;
        this.theme = resolveStageTheme(paletteFill, backdrop);

        this.canvas = document.createElement('canvas');
        this.canvas.width = this.width;
        this.canvas.height = this.height;

        this._generate(this.canvas.getContext('2d'), paletteFill, rng);
    }

    /** 立体リブ回廊・凹み空洞（視差 0.25x）をオフスクリーンへ描き切る。 */
    _generate(ctx, paletteFill, rng) {
        const W = this.width;
        const H = this.height;

        this.colors = backdropColors(paletteFill, this.backdrop);
        const { voidColor } = this.colors;
        const theme = this.theme;
        const accent = AMBIENT_ACCENTS[theme] || AMBIENT_ACCENTS.cave_mine;

        // 1) 深層大気グラデーション空洞（最初の fillRect はテスト契約どおり全面 voidColor）
        ctx.fillStyle = voidColor;
        ctx.fillRect(0, 0, W, H);
        if (typeof ctx.createLinearGradient === 'function') {
            const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
            skyGrad.addColorStop(0.0, withAlpha(lerpColor(voidColor, accent.top, 0.40), 0.82));
            skyGrad.addColorStop(0.5, withAlpha(voidColor, 0.14));
            skyGrad.addColorStop(1.0, withAlpha(lerpColor(voidColor, accent.bottom, 0.45), 0.86));
            ctx.fillStyle = skyGrad;
            ctx.fillRect(0, 0, W, H);
        }

        // 2) 全面に広がる立体リブ回廊・湾曲アーチ・凹み空洞
        renderSculptedCavernBackdrop({ ctx, rng, W, H, theme, colors: this.colors, accent });

        // 3) 仕上げの暗部大気ベールで全体をロートーンに沈め、前景の機体・弾・地形の識別性を最優先する
        if (typeof ctx.createLinearGradient === 'function') {
            const deepShade = lerpColor(voidColor, '#000000', 0.48);
            const veil = ctx.createLinearGradient(0, 0, 0, H);
            veil.addColorStop(0.0, withAlpha(deepShade, 0.42));
            veil.addColorStop(0.5, withAlpha(deepShade, 0.34));
            veil.addColorStop(1.0, withAlpha(deepShade, 0.46));
            ctx.fillStyle = veil;
            ctx.fillRect(0, 0, W, H);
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

    /** 遠景の可視矩形をブロック転送する。 */
    draw(ctx, camX, camY) {
        ctx.drawImage(
            this.canvas,
            this.sourceX(camX), this.sourceY(camY), CANVAS_WIDTH, CANVAS_HEIGHT,
            camX, camY, CANVAS_WIDTH, CANVAS_HEIGHT
        );
    }
}

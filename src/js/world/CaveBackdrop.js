// ============================================
// CaveBackdrop - HoverAttack2026 全7ステージ別 HD-2D 洞窟遠景レイヤー
// ============================================
//
// マップ生成時に遠景を1枚のオフスクリーンcanvasへ描き切り、
// 以後は毎フレーム drawImage 1回で可視矩形を転送するだけにする。
// カメラ可動範囲の FAR_BG_PARALLAX 倍しか流れないため、canvas は
// 前景のタイルキャッシュよりずっと小さくて済む。
//
// 全7ステージそれぞれの世界観を描き分けつつ、前景（地形・機体・弾）の視認性を
// 絶対に損なわないよう、すべての不透明装飾は前景輝度の 0.45 倍以下・大気光は
// 極淡アルファのグラデーションに厳格に抑えている（globalAlpha 未使用・game.rng 非汚染）。
//
// ステージ別テーマ（resolveStageTheme が paletteFill と backdrop から自動判定）:
// - stage 1 (cave_mine / #8B4513): 赤土の鍾乳洞＆古い採掘坑道木組・琥珀鉱脈
// - stage 2 (cave_orb  / #A0522D): 斜面断層岩盤＆黒曜石(Orb)結晶クラスター・深層地熱裂け目
// - stage 3 (cave_town / #B8860B): 黄金砂岩の地下渓谷＆遠景の崖の集落・吊り橋シルエット
// - stage 4 (wet       / #2E8B57): 翡翠の地底湖・遠景の滝カーテン・古代シダ＆発光苔
// - stage 5 (snow      / #4682B4): 氷河クリスタル大氷洞・2層オーロラ天窓・雪の針葉樹谷
// - stage 6 (fog       / #4B3621): 霧の巨大地下工業地帯・ドームサイロ・ノコギリ屋根工場＆蒸気煙突
// - stage 7 (machine   / #483D8B): 洞窟を呑み込んだ巨大機械要塞・サーキュラーリアクター＆六角隔壁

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
 * ステージパレット色と backdrop から 7 面固有の視覚テーマを導出する。
 * STAGE_ENVIRONMENTS の backdrop('cave'/'wet'/'snow'/'fog'/'machine') 契約を保ったまま、
 * 1〜3 面の 'cave' をパレット色で自然に描き分ける。
 */
export function resolveStageTheme(paletteFill, backdrop = 'cave') {
    if (backdrop !== 'cave') return backdrop;
    const hex = String(paletteFill || '').toUpperCase();
    if (hex === '#A0522D') return 'cave_orb';   // Stage 2: Sienna（坂と転がる Orb）
    if (hex === '#B8860B') return 'cave_town';  // Stage 3: DarkGoldenrod（洞窟の町）
    return 'cave_mine';                         // Stage 1: Brown（採掘鍾乳洞）
}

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
const BAND_THICKNESS_RANGE = 84;
const SEGMENT_WIDTH = 96;
const EDGE_JITTER = 34;
const HIGHLIGHT_THICKNESS = 13;

const SPIKE_CHANCE = 0.46;
const SPIKE_HALF_WIDTH = 22;
const SPIKE_HALF_WIDTH_SNOW = 9;
const SPIKE_LENGTH_MIN = 36;
const SPIKE_LENGTH_RANGE = 92;

/** 7 ステージ別の環境アクセント色（すべて極淡アルファで重ねるため前景の視認性を損なわない） */
const AMBIENT_ACCENTS = {
    cave_mine: { top: '#1A130D', bottom: '#2B150B', glow: '#D98E4A', crystal: '#E6A052', ray: '#B87842' },
    cave_orb:  { top: '#1E1118', bottom: '#30130E', glow: '#A86BE8', crystal: '#E86A3C', ray: '#C87058' },
    cave_town: { top: '#1E180B', bottom: '#261A0A', glow: '#E6B458', crystal: '#DF9A42', ray: '#C89E4A' },
    wet:       { top: '#051E32', bottom: '#03121E', glow: '#2AE8D8', crystal: '#36C8FF', ray: '#38D6C8' },
    snow:      { top: '#0B1E38', bottom: '#112A48', glow: '#78E4FF', crystal: '#C4F0FF', ray: '#8CE2FF' },
    fog:       { top: '#161B24', bottom: '#1F232C', glow: '#B8C8DC', crystal: '#E59A46', ray: '#A8B6C8' },
    machine:   { top: '#091022', bottom: '#12182B', glow: '#38B6FF', crystal: '#EE9038', ray: '#48A6F0' },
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
        this.theme = resolveStageTheme(paletteFill, backdrop);

        this.canvas = document.createElement('canvas');
        this.canvas.width = this.width;
        this.canvas.height = this.height;

        this._generate(this.canvas.getContext('2d'), paletteFill, rng);
    }

    /**
     * 2026年版 全7ステージ別 HD-2D 遠景をオフスクリーンへ描き切る。
     * 視認性を最優先し、低輝度・低コントラストで奥行きと各面の世界観を表現する。
     */
    _generate(ctx, paletteFill, rng) {
        const W = this.width;
        const H = this.height;

        this.colors = backdropColors(paletteFill, this.backdrop);
        const { voidColor, rockDark, rockLight } = this.colors;
        const theme = this.theme;
        const accent = AMBIENT_ACCENTS[theme] || AMBIENT_ACCENTS.cave_mine;

        // 1) 深層大気グラデーション空洞（最初の fillRect はテスト契約どおり全面 voidColor）
        ctx.fillStyle = voidColor;
        ctx.fillRect(0, 0, W, H);
        if (typeof ctx.createLinearGradient === 'function') {
            const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
            skyGrad.addColorStop(0.0, withAlpha(lerpColor(voidColor, accent.top, 0.42), 0.85));
            skyGrad.addColorStop(0.5, withAlpha(voidColor, 0.16));
            skyGrad.addColorStop(1.0, withAlpha(lerpColor(voidColor, accent.bottom, 0.48), 0.90));
            ctx.fillStyle = skyGrad;
            ctx.fillRect(0, 0, W, H);
        }

        // 2) 最遠景の環境光・オーロラ・地熱霞（控えめアルファで奥行きを演出）
        this._drawDeepAtmosphere(ctx, rng, W, H, theme, accent);

        // 3) 遠方の洞窟大アーチ＆石柱シルエット（縦の空間スケールを作る）
        this._drawFarCaveArches(ctx, rng, W, H, voidColor, rockDark, theme);
        this._drawFarPillars(ctx, rng, W, H, voidColor, rockDark, theme, accent);

        // 4) 奥側のテーマ固有構造物（霧の工場／要塞リアクター＆ハニカム隔壁／遠景の崖集落）
        if (theme === 'fog') this._drawFogIndustry(ctx, rng, W, H, accent);
        if (theme === 'machine') this._drawMachineMegastructure(ctx, rng, W, H, accent);
        if (theme === 'cave_town') this._drawFarCanyonVillage(ctx, rng, W, H, voidColor, rockDark, accent);

        // 5) 多層岩バンド（最奥の霞んだ岩稜 → 手前の立体地層＆鍾乳石/石筍/氷柱）
        const bandCount = Math.max(1, Math.round(H / BAND_SPACING));
        const farRock = lerpColor(voidColor, rockDark, 0.48);
        for (let b = 0; b < bandCount; b++) {
            const farY = ((b + 0.18) / bandCount) * H;
            this._drawFarRockRidge(ctx, rng, farY, farRock, accent, theme);
        }
        for (let b = 0; b < bandCount; b++) {
            const centerY = ((b + 0.5) / bandCount) * H;
            this._drawRockBand(ctx, rng, centerY, rockDark, rockLight, theme, accent);
        }

        // 6) テーマ別の遠景ディテール（視認性を損なわない低輝度・繊細表現）
        if (theme === 'cave_mine') this._drawMineCaveDecor(ctx, rng, W, H, voidColor, rockDark, accent);
        if (theme === 'cave_orb') this._drawOrbCrystalDecor(ctx, rng, W, H, voidColor, rockDark, accent);
        if (theme === 'cave_town') this._drawCanyonBridges(ctx, rng, W, H, voidColor, rockDark, accent);
        if (theme === 'wet') this._drawWetDecor(ctx, rng, W, H, accent);
        if (theme === 'snow') this._drawSnowDecor(ctx, rng, W, H, accent);
        if (theme === 'machine') this._drawMachineDecor(ctx, rng, W, H, bandCount, accent);

        // 7) 最後に薄い大気遠近ベールを掛けて全体を奥へ沈め、前景との分離を確実にする
        if (typeof ctx.createLinearGradient === 'function') {
            const veil = ctx.createLinearGradient(0, 0, 0, H);
            veil.addColorStop(0.0, withAlpha(voidColor, 0.18));
            veil.addColorStop(0.5, withAlpha(voidColor, 0.08));
            veil.addColorStop(1.0, withAlpha(voidColor, 0.24));
            ctx.fillStyle = veil;
            ctx.fillRect(0, 0, W, H);
        }
    }

    /** 最遠景の大気グロー（雪面は2層オーロラ、2面は深層地熱霞、その他は淡い天窓光） */
    _drawDeepAtmosphere(ctx, rng, W, H, theme, accent) {
        if (typeof ctx.createRadialGradient !== 'function') return;

        const glowCount = Math.max(2, Math.round(W / 480));
        for (let i = 0; i < glowCount; i++) {
            const gx = (i + 0.25 + rng.next() * 0.5) * (W / glowCount);
            const gy = theme === 'cave_orb'
                ? H * (0.62 + rng.next() * 0.30)   // 2面は下層からの地熱
                : H * (0.18 + rng.next() * 0.54);
            const radius = 155 + rng.next() * 175;
            const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
            const alpha = theme === 'snow' ? 0.11 : (theme === 'fog' ? 0.07 : 0.085);
            grad.addColorStop(0, withAlpha(accent.glow, alpha));
            grad.addColorStop(0.5, withAlpha(accent.glow, alpha * 0.30));
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(gx - radius, gy - radius, radius * 2, radius * 2);
        }

        // 2面（深層鉱脈）: 谷底からのごく淡い赤銅地熱グラデーション
        if (theme === 'cave_orb' && typeof ctx.createLinearGradient === 'function') {
            const magma = ctx.createLinearGradient(0, H * 0.68, 0, H);
            magma.addColorStop(0, 'rgba(210, 82, 36, 0)');
            magma.addColorStop(0.65, 'rgba(185, 65, 28, 0.08)');
            magma.addColorStop(1, 'rgba(220, 88, 36, 0.14)');
            ctx.fillStyle = magma;
            ctx.fillRect(0, H * 0.68, W, H * 0.32);
        }

        // 5面（雪と氷）: 洞窟天窓から透ける 2 層オーロラカーテン
        if (theme === 'snow' && typeof ctx.createLinearGradient === 'function') {
            for (let i = 0; i < 3; i++) {
                const bx = (i + 0.18) * (W / 3) + rng.next() * 90;
                const bw = 135 + rng.next() * 110;
                const g = ctx.createLinearGradient(bx, 0, bx + 85, H * 0.58);
                g.addColorStop(0, 'rgba(90, 235, 255, 0.0)');
                g.addColorStop(0.32, 'rgba(75, 220, 255, 0.10)');
                g.addColorStop(0.62, 'rgba(135, 145, 255, 0.065)');
                g.addColorStop(1, 'rgba(80, 180, 255, 0.0)');
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.moveTo(bx, 0);
                ctx.lineTo(bx + bw, 0);
                ctx.lineTo(bx + bw + 75, H * 0.60);
                ctx.lineTo(bx + 36, H * 0.60);
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    /** 最奥の巨大な洞窟ドームアーチ（単調な横縞感をなくし、大空洞の空間感を生む） */
    _drawFarCaveArches(ctx, rng, W, H, voidColor, rockDark, theme) {
        if (theme === 'machine' || theme === 'fog') return;
        const archColor = lerpColor(voidColor, rockDark, 0.34);
        const span = 340;
        ctx.fillStyle = archColor;
        for (let x = -40; x < W + 40; x += span) {
            const cx = x + span * 0.5 + (rng.next() - 0.5) * 60;
            const archW = span * (0.48 + rng.next() * 0.22);
            const topY = H * (0.06 + rng.next() * 0.16);
            // 天井から左右へ垂れる緩やかな洞窟アーチ袖壁
            ctx.beginPath();
            ctx.moveTo(cx - archW, 0);
            ctx.lineTo(cx + archW, 0);
            ctx.lineTo(cx + archW, topY + 75);
            ctx.quadraticCurveTo(cx, topY - 12, cx - archW, topY + 75);
            ctx.closePath();
            ctx.fill();
        }
    }

    /** 最奥にそびえる巨大な洞窟石柱シルエット（テーマ別に形状を変える） */
    _drawFarPillars(ctx, rng, W, H, voidColor, rockDark, theme, accent) {
        const pillarColor = lerpColor(voidColor, rockDark, 0.52);
        const rimColor = lerpColor(rockDark, accent.ray, 0.14);
        const step = theme === 'cave_town' ? 320 : 275;

        for (let x = 60; x < W - 40; x += step) {
            if (rng.next() < 0.35) continue;
            const px = x + (rng.next() - 0.5) * 90;
            const topW = 34 + rng.next() * 48;
            const waistW = topW * (0.46 + rng.next() * 0.22);
            const botW = topW * (0.95 + rng.next() * 0.34);
            const midY = H * (0.34 + rng.next() * 0.30);
            // 2面（断層）は柱自体をわずかに斜め傾けて地殻変動感を演出
            const skew = theme === 'cave_orb' ? (rng.next() < 0.5 ? -36 : 36) : 0;

            ctx.fillStyle = pillarColor;
            ctx.beginPath();
            ctx.moveTo(px - topW / 2, 0);
            ctx.lineTo(px + topW / 2, 0);
            ctx.lineTo(px + waistW / 2 + skew * 0.5, midY);
            ctx.lineTo(px + botW / 2 + skew, H);
            ctx.lineTo(px - botW / 2 + skew, H);
            ctx.lineTo(px - waistW / 2 + skew * 0.5, midY);
            ctx.closePath();
            ctx.fill();

            // 左側エッジにほんのり環境光リム（控えめアルファ）
            ctx.fillStyle = withAlpha(rimColor, 0.18);
            ctx.beginPath();
            ctx.moveTo(px - topW / 2, 0);
            ctx.lineTo(px - topW / 2 + 4, 0);
            ctx.lineTo(px - waistW / 2 + skew * 0.5 + 3.5, midY);
            ctx.lineTo(px - botW / 2 + skew + 5, H);
            ctx.lineTo(px - botW / 2 + skew, H);
            ctx.lineTo(px - waistW / 2 + skew * 0.5, midY);
            ctx.closePath();
            ctx.fill();
        }
    }

    /** 最奥の霞んだ遠層岩稜（近層岩バンドの背後に重ねて立体奥行きを増す） */
    _drawFarRockRidge(ctx, rng, centerY, farRock, accent, theme) {
        const segW = SEGMENT_WIDTH * 1.5;
        const segCount = Math.ceil(this.width / segW) + 1;
        const thickness = 54 + rng.next() * 52;
        const top = [];
        const bottom = [];
        const isSloped = theme === 'cave_orb';
        for (let i = 0; i < segCount; i++) {
            const slopeShift = isSloped ? ((i % 4) - 1.5) * 14 : 0;
            top.push(centerY - thickness * 0.5 + (rng.next() - 0.5) * 42 + slopeShift);
            bottom.push(centerY + thickness * 0.5 + (rng.next() - 0.5) * 28 + slopeShift);
        }
        ctx.fillStyle = farRock;
        ctx.beginPath();
        ctx.moveTo(0, top[0]);
        for (let i = 1; i < segCount; i++) ctx.lineTo(i * segW, top[i]);
        for (let i = segCount - 1; i >= 0; i--) ctx.lineTo(i * segW, bottom[i]);
        ctx.closePath();
        ctx.fill();

        // 遠層の極薄い大気リムエッジ
        ctx.strokeStyle = withAlpha(accent.glow, 0.06);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, top[0]);
        for (let i = 1; i < segCount; i++) ctx.lineTo(i * segW, top[i]);
        ctx.stroke();
    }

    /**
     * 岩の層を1枚描く。立体グラデーション・地層ストライプ（2面は斜め断層）・上端ハイライト・鍾乳石/石筍/氷柱。
     */
    _drawRockBand(ctx, rng, centerY, rockDark, rockLight, theme = 'cave_mine', accent = AMBIENT_ACCENTS.cave_mine) {
        const isSnow = theme === 'snow';
        const isSloped = theme === 'cave_orb';
        const spikeHalfWidth = isSnow ? SPIKE_HALF_WIDTH_SNOW : SPIKE_HALF_WIDTH;
        const highlightColor = isSnow ? lerpColor(rockLight, '#FFFFFF', 0.05) : rockLight;
        const segCount = Math.ceil(this.width / SEGMENT_WIDTH) + 1;
        const thickness = BAND_THICKNESS_MIN + rng.next() * BAND_THICKNESS_RANGE;

        const top = [];
        const bottom = [];
        for (let i = 0; i < segCount; i++) {
            top.push(centerY - thickness / 2 + (rng.next() - 0.5) * EDGE_JITTER);
            bottom.push(centerY + thickness / 2 + (rng.next() - 0.5) * EDGE_JITTER);
        }

        const spikes = [];
        const stalagmites = [];
        for (let i = 0; i < segCount - 1; i++) {
            spikes.push(rng.next() < SPIKE_CHANCE
                ? SPIKE_LENGTH_MIN + rng.next() * SPIKE_LENGTH_RANGE
                : 0);
            // 1面・4面は上向きの石筍シルエットも適度に交えて自然な洞窟感にする
            stalagmites.push((theme === 'cave_mine' || theme === 'wet') && rng.next() < 0.24
                ? 22 + rng.next() * 42
                : 0);
        }

        // 岩本体パスを組み立て
        const traceBand = () => {
            ctx.beginPath();
            ctx.moveTo(0, top[0]);
            for (let i = 1; i < segCount; i++) {
                const upLen = stalagmites[i - 1];
                if (upLen > 0) {
                    const midX = (i - 0.5) * SEGMENT_WIDTH;
                    const baseY = (top[i - 1] + top[i]) / 2;
                    ctx.lineTo(midX - 14, baseY);
                    ctx.lineTo(midX, baseY - upLen);
                    ctx.lineTo(midX + 14, baseY);
                }
                ctx.lineTo(i * SEGMENT_WIDTH, top[i]);
            }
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
            bandGrad.addColorStop(0.0, withAlpha(rockLight, 0.30));
            bandGrad.addColorStop(0.45, 'rgba(0,0,0,0)');
            bandGrad.addColorStop(1.0, 'rgba(0, 4, 12, 0.40)');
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

        // 2026 HD-2D リッジ光エッジ（上端の薄い大気リムライン、控えめで視認性保護）
        ctx.strokeStyle = withAlpha(accent.glow, isSnow ? 0.18 : 0.10);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, top[0] + 1);
        for (let i = 1; i < segCount; i++) ctx.lineTo(i * SEGMENT_WIDTH, top[i] + 1);
        ctx.stroke();

        // 岩層内部の地層ストライプ（2面は斜め断層、その他は緩やかな水平地層）
        ctx.strokeStyle = 'rgba(0, 4, 12, 0.24)';
        ctx.lineWidth = 1.8;
        if (isSloped) {
            for (let i = 0; i < segCount - 1; i++) {
                const x0 = i * SEGMENT_WIDTH;
                const x1 = (i + 1) * SEGMENT_WIDTH;
                ctx.beginPath();
                ctx.moveTo(x0, top[i] + 10);
                ctx.lineTo(x1, bottom[i + 1] - 6);
                ctx.stroke();
            }
        } else {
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
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.20)';
        ctx.lineWidth = 1;
        for (let i = 1; i < segCount - 1; i += 2) {
            const cx = i * SEGMENT_WIDTH + (rng.next() - 0.5) * 40;
            const y0 = top[i] + 16;
            const y1 = bottom[i] - 8;
            ctx.beginPath();
            ctx.moveTo(cx, y0);
            ctx.lineTo(cx + (rng.next() - 0.5) * 26, (y0 + y1) * 0.5);
            ctx.lineTo(cx + (rng.next() - 0.5) * 20, y1);
            ctx.stroke();
        }

        // 氷柱の透光ハイライト（5面のみ）
        if (isSnow) {
            ctx.fillStyle = 'rgba(175, 232, 255, 0.13)';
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

    /** 1面（赤土の採掘鍾乳洞）: 古い坑道の木組支保工シルエットと淡い琥珀鉱脈 */
    _drawMineCaveDecor(ctx, rng, W, H, voidColor, rockDark, accent) {
        const timberColor = lerpColor(voidColor, rockDark, 0.58);
        // 遠景に点在する古い坑道の木組アーチ枠（低輝度シルエット）
        for (let x = 90; x < W - 80; x += 280) {
            if (rng.next() < 0.35) continue;
            const tx = x + (rng.next() - 0.5) * 80;
            const ty = H * (0.24 + rng.next() * 0.48);
            const tw = 64 + rng.next() * 44;
            const th = 72 + rng.next() * 58;
            ctx.fillStyle = timberColor;
            ctx.fillRect(tx, ty, 7, th);
            ctx.fillRect(tx + tw - 7, ty, 7, th);
            ctx.fillRect(tx - 6, ty, tw + 12, 8);
            // 斜め控え柱
            ctx.strokeStyle = timberColor;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(tx + 6, ty + 24); ctx.lineTo(tx + 24, ty + 7);
            ctx.moveTo(tx + tw - 6, ty + 24); ctx.lineTo(tx + tw - 24, ty + 7);
            ctx.stroke();
        }
        // 岩壁に走る淡い琥珀鉱脈クリスタル
        const count = Math.max(8, Math.round(W / 135));
        for (let i = 0; i < count; i++) {
            const cx = rng.next() * W;
            const cy = H * 0.16 + rng.next() * H * 0.68;
            const h = 7 + rng.next() * 12;
            const w = 2.5 + rng.next() * 3.5;
            ctx.fillStyle = withAlpha(accent.crystal, 0.20);
            ctx.beginPath();
            ctx.moveTo(cx, cy - h);
            ctx.lineTo(cx + w, cy);
            ctx.lineTo(cx, cy + h * 0.35);
            ctx.lineTo(cx - w, cy);
            ctx.closePath();
            ctx.fill();
        }
    }

    /** 2面（斜面と転がる黒曜石 Orb の地熱洞窟）: 巨大な黒曜石＆紫鉱脈クラスターと地熱亀裂 */
    _drawOrbCrystalDecor(ctx, rng, W, H, voidColor, rockDark, accent) {
        const obsidian = lerpColor(voidColor, '#161022', 0.45);
        // 岩棚から斜めに突き出す巨大黒曜石クラスター群
        for (let x = 60; x < W - 40; x += 150) {
            if (rng.next() < 0.28) continue;
            const cx = x + (rng.next() - 0.5) * 65;
            const cy = H * (0.22 + rng.next() * 0.64);
            const blades = 3 + Math.floor(rng.next() * 3);
            for (let b = 0; b < blades; b++) {
                const ang = -Math.PI / 2 + (b - (blades - 1) / 2) * 0.32 + (rng.next() - 0.5) * 0.15;
                const len = 18 + rng.next() * 26;
                const hw = 4 + rng.next() * 4;
                const tx = cx + Math.cos(ang) * len;
                const ty = cy + Math.sin(ang) * len;
                const nx = -Math.sin(ang) * hw;
                const ny = Math.cos(ang) * hw;
                ctx.fillStyle = obsidian;
                ctx.beginPath();
                ctx.moveTo(cx - nx, cy - ny);
                ctx.lineTo(tx, ty);
                ctx.lineTo(cx + nx, cy + ny);
                ctx.closePath();
                ctx.fill();
                // 結晶面の極淡い紫リム（Orb の世界観と響き合う）
                ctx.strokeStyle = withAlpha(accent.glow, 0.22);
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(cx - nx * 0.5, cy - ny * 0.5);
                ctx.lineTo(tx, ty);
                ctx.stroke();
            }
            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(cx, cy - 8, 0, cx, cy - 8, 28);
                g.addColorStop(0, withAlpha(accent.glow, 0.11));
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.fillRect(cx - 28, cy - 36, 56, 56);
            }
        }
        // 奥の岩壁を走る淡い地熱の亀裂脈
        for (let x = 80; x < W - 80; x += 260) {
            const vx = x + rng.next() * 80;
            const vy = H * (0.55 + rng.next() * 0.30);
            ctx.strokeStyle = withAlpha(accent.crystal, 0.16);
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(vx, vy);
            ctx.lineTo(vx + 16, vy + 18);
            ctx.lineTo(vx + 8, vy + 42);
            ctx.lineTo(vx + 24, vy + 66);
            ctx.stroke();
        }
    }

    /** 3面（黄金砂岩の地下渓谷＆洞窟の町）: 遠景の崖に立ち並ぶ日干し煉瓦の塔シルエット */
    _drawFarCanyonVillage(ctx, rng, W, H, voidColor, rockDark, accent) {
        const towerColor = lerpColor(voidColor, rockDark, 0.60);
        for (let x = 50; x < W - 50; x += 180) {
            if (rng.next() < 0.28) continue;
            const clusterX = x + (rng.next() - 0.5) * 50;
            const baseY = H * (0.48 + rng.next() * 0.36);
            const count = 2 + Math.floor(rng.next() * 3);
            for (let k = 0; k < count; k++) {
                const tw = 16 + rng.next() * 18;
                const th = 38 + rng.next() * 58;
                const tx = clusterX + k * (tw + 4);
                const topY = baseY - th;
                // シバーム風の上がやや細い塔シルエット
                ctx.fillStyle = towerColor;
                ctx.beginPath();
                ctx.moveTo(tx + 2, topY);
                ctx.lineTo(tx + tw - 2, topY);
                ctx.lineTo(tx + tw, baseY);
                ctx.lineTo(tx, baseY);
                ctx.closePath();
                ctx.fill();
                // 屋上の胸壁
                for (let cx = tx + 2; cx < tx + tw - 4; cx += 6) {
                    ctx.fillRect(cx, topY - 3, 3, 3);
                }
                // 遠くに灯る極小・超低輝度の窓明かり（弾と見間違えない暗さ）
                ctx.fillStyle = withAlpha(accent.crystal, 0.20);
                for (let wy = topY + 8; wy < baseY - 12; wy += 12) {
                    if (rng.next() < 0.45) ctx.fillRect(tx + 5, wy, 2, 3);
                    if (tw > 22 && rng.next() < 0.45) ctx.fillRect(tx + tw - 8, wy, 2, 3);
                }
            }
        }
    }

    /** 3面: 遠景渓谷をまたぐ細い吊り橋シルエット */
    _drawCanyonBridges(ctx, rng, W, H, voidColor, rockDark, accent) {
        const bridgeColor = lerpColor(voidColor, rockDark, 0.55);
        for (let x = 120; x < W - 160; x += 380) {
            if (rng.next() < 0.4) continue;
            const y = H * (0.28 + rng.next() * 0.40);
            const span = 120 + rng.next() * 90;
            const sag = 16 + rng.next() * 14;
            ctx.strokeStyle = bridgeColor;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo(x + span / 2, y + sag, x + span, y);
            ctx.stroke();
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, y - 8);
            ctx.quadraticCurveTo(x + span / 2, y + sag - 7, x + span, y - 8);
            ctx.stroke();
            // 橋の中央に極淡いランタン点
            ctx.fillStyle = withAlpha(accent.glow, 0.22);
            ctx.fillRect(x + span / 2 - 1, y + sag * 0.52 + 2, 2, 2);
        }
    }

    /** 4面（翡翠の地底湖）: 遠景の滝カーテン・深水帯・水面シマー・古代シダ＆バイオルミネッセンス苔 */
    _drawWetDecor(ctx, rng, W, H, accent) {
        // 遠景の細長い滝カーテン（岩棚から静かに落ちる水の筋）
        if (typeof ctx.createLinearGradient === 'function') {
            for (let x = 90; x < W - 60; x += 260) {
                if (rng.next() < 0.35) continue;
                const wx = x + rng.next() * 90;
                const wy0 = H * (0.12 + rng.next() * 0.24);
                const ww = 8 + rng.next() * 10;
                const wfGrad = ctx.createLinearGradient(wx, wy0, wx, H * 0.84);
                wfGrad.addColorStop(0, 'rgba(90, 225, 220, 0.0)');
                wfGrad.addColorStop(0.2, 'rgba(95, 225, 220, 0.10)');
                wfGrad.addColorStop(0.85, 'rgba(130, 240, 235, 0.13)');
                wfGrad.addColorStop(1, 'rgba(130, 240, 235, 0.0)');
                ctx.fillStyle = wfGrad;
                ctx.fillRect(wx, wy0, ww, H * 0.84 - wy0);
            }
        }

        // 下部の深水帯
        ctx.fillStyle = lerpColor(this.colors.voidColor, '#000000', 0.5);
        ctx.fillRect(0, H * 0.8, W, H * 0.2);

        // 下部水面シマー反射帯
        if (typeof ctx.createLinearGradient === 'function') {
            const waterGlow = ctx.createLinearGradient(0, H * 0.78, 0, H);
            waterGlow.addColorStop(0, 'rgba(42, 232, 216, 0.13)');
            waterGlow.addColorStop(0.3, 'rgba(20, 120, 175, 0.07)');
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
            ctx.fillStyle = withAlpha(accent.glow, 0.22);
            ctx.fillRect(dx, dy + len - 6, 3, 6);
            ctx.fillStyle = lerpColor(this.colors.rockLight, '#3A6A90', 0.27);
        }

        // 遠景の古代シダシルエット
        const fernColor = lerpColor(this.colors.voidColor, this.colors.rockDark, 0.70);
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

        // バイオルミネッセンス発光苔クラスター（控えめな光）
        for (let x = 40; x < W; x += 135) {
            if (rng.next() < 0.42) continue;
            const bx = x + rng.next() * 70;
            const by = H * 0.2 + rng.next() * H * 0.55;
            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(bx, by, 0, bx, by, 24);
                g.addColorStop(0, withAlpha(accent.glow, 0.18));
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.fillRect(bx - 24, by - 24, 48, 48);
            }
            ctx.fillStyle = withAlpha(accent.glow, 0.34);
            ctx.fillRect(bx - 2, by - 2, 4, 4);
        }
    }

    /** 5面（雪と氷）: 遠景の針葉樹林シルエット・氷結晶スパークル＆下部の冷気霧帯 */
    _drawSnowDecor(ctx, rng, W, H, accent) {
        const treeColor = lerpColor(this.colors.voidColor, this.colors.rockDark, 0.66);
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
            ctx.strokeStyle = withAlpha(accent.crystal, 0.13);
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
            mist.addColorStop(1, 'rgba(130, 195, 240, 0.14)');
            ctx.fillStyle = mist;
            ctx.fillRect(0, H * 0.72, W, H * 0.28);
        }
        for (let i = 0; i < Math.round(W / 105); i++) {
            const sx = rng.next() * W;
            const sy = rng.next() * H * 0.85;
            const r = 3.5 + rng.next() * 6;
            ctx.strokeStyle = withAlpha(accent.crystal, 0.15);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(sx - r, sy); ctx.lineTo(sx + r, sy);
            ctx.moveTo(sx, sy - r); ctx.lineTo(sx, sy + r);
            ctx.stroke();
        }
    }

    /** 6面（霧の工場地帯）: 霞んだ遠景サイロ・ノコギリ屋根工場棟・蒸気煙突・ガントリークレーン・鉄塔 */
    _drawFogIndustry(ctx, rng, W, H, accent) {
        // 6面 Cafe Noir (#4B3621) の前景輝度 0.45倍上限（約25）に収めるため低輝度に抑える
        const siloColor = lerpColor(this.colors.voidColor, '#161A22', 0.42);
        const strutColor = lerpColor(this.colors.voidColor, '#1C212C', 0.38);

        // 遠景の水平連絡ダクト橋
        ctx.fillStyle = siloColor;
        ctx.fillRect(0, H * 0.64, W, 8);
        ctx.fillStyle = withAlpha('#8FA4BF', 0.08);
        ctx.fillRect(0, H * 0.64, W, 1.5);

        for (let x = 30; x < W; x += 195) {
            const kind = rng.next();
            const bx = x + rng.next() * 55;
            if (kind < 0.36) {
                // 巨大サイロ＋上部ドーム＋航空障害灯
                const w = 54 + rng.next() * 44;
                const h = 180 + rng.next() * 190;
                const topY = H - h;
                ctx.fillStyle = siloColor;
                ctx.fillRect(bx, topY, w, h);
                ctx.beginPath();
                ctx.arc(bx + w * 0.5, topY, w * 0.46, Math.PI, 0);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = withAlpha('#8FA4BF', 0.12);
                ctx.fillRect(bx, topY, 4, h);
                ctx.fillStyle = withAlpha('#8FA4BF', 0.07);
                for (let ry = topY + 28; ry < H - 20; ry += 42) {
                    ctx.fillRect(bx, ry, w, 2);
                }
                const ly = topY - w * 0.46 - 2;
                ctx.fillStyle = withAlpha(accent.crystal, 0.45);
                ctx.fillRect(bx + w * 0.5 - 2, ly - 2, 4, 4);
                if (typeof ctx.createRadialGradient === 'function') {
                    const g = ctx.createRadialGradient(bx + w * 0.5, ly, 0, bx + w * 0.5, ly, 16);
                    g.addColorStop(0, withAlpha(accent.crystal, 0.20));
                    g.addColorStop(1, 'rgba(0,0,0,0)');
                    ctx.fillStyle = g;
                    ctx.fillRect(bx + w * 0.5 - 16, ly - 16, 32, 32);
                }
            } else if (kind < 0.70) {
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
                    ctx.fillStyle = withAlpha(accent.crystal, 0.12);
                    ctx.fillRect(rx + 6, topY + 14, bayW - 12, 4);
                    ctx.fillStyle = siloColor;
                }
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
                        sg.addColorStop(0, `rgba(180, 195, 215, ${0.10 - p * 0.025})`);
                        sg.addColorStop(1, 'rgba(180, 195, 215, 0)');
                        ctx.fillStyle = sg;
                        ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
                    }
                }
            } else {
                // ガントリークレーン＆トラス鉄塔シルエット
                const topY = H * (0.28 + rng.next() * 0.25);
                const wTop = 18;
                const wBot = 58;
                ctx.strokeStyle = strutColor;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(bx - wTop / 2, topY); ctx.lineTo(bx - wBot / 2, H);
                ctx.moveTo(bx + wTop / 2, topY); ctx.lineTo(bx + wBot / 2, H);
                // 水平クレーンジブ桁
                ctx.moveTo(bx - 42, topY + 12); ctx.lineTo(bx + 68, topY + 12);
                ctx.moveTo(bx, topY); ctx.lineTo(bx + 62, topY + 12);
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

    /** 7面（機械要塞）: 最奥の六角ハニカム隔壁＆巨大サーキュラーリアクター */
    _drawMachineMegastructure(ctx, rng, W, H, accent) {
        // 極薄い六角ハニカム隔壁グリッド（要塞中枢の質感）
        const hexR = 34;
        const dx = hexR * 1.5;
        const dy = hexR * Math.sqrt(3);
        ctx.strokeStyle = 'rgba(40, 62, 102, 0.18)';
        ctx.lineWidth = 1;
        for (let col = 0; col * dx < W + hexR; col++) {
            for (let row = 0; row * dy < H + hexR; row++) {
                if ((col + row) % 3 !== 0) continue;
                const hx = col * dx;
                const hy = row * dy + (col % 2 ? dy / 2 : 0);
                ctx.beginPath();
                for (let k = 0; k < 6; k++) {
                    const a = (k * Math.PI) / 3;
                    const vx = hx + Math.cos(a) * hexR;
                    const vy = hy + Math.sin(a) * hexR;
                    if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
                }
                ctx.closePath();
                ctx.stroke();
            }
        }

        // 巨大サーキュラーリアクター（二重リング＋放射放熱リブ）
        const ringCount = Math.max(2, Math.round(W / 540));
        for (let i = 0; i < ringCount; i++) {
            const cx = (i + 0.5) * (W / ringCount) + (rng.next() - 0.5) * 90;
            const cy = H * (0.32 + rng.next() * 0.36);
            const r = 82 + rng.next() * 60;

            ctx.strokeStyle = 'rgba(34, 48, 74, 0.52)';
            ctx.lineWidth = 10;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = withAlpha(accent.glow, 0.16);
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(cx, cy, r - 12, 0, Math.PI * 2);
            ctx.stroke();

            // 放射放熱リブ（8方向）
            ctx.strokeStyle = 'rgba(28, 40, 64, 0.45)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            for (let k = 0; k < 8; k++) {
                const a = (k * Math.PI) / 4;
                ctx.moveTo(cx + Math.cos(a) * (r * 0.42), cy + Math.sin(a) * (r * 0.42));
                ctx.lineTo(cx + Math.cos(a) * (r + 8), cy + Math.sin(a) * (r + 8));
            }
            ctx.stroke();

            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.85);
                g.addColorStop(0, withAlpha(accent.glow, 0.11));
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
            }
        }
    }

    /** 7面（洞窟を改造した要塞）: 立体配管・隔壁パネル・斜めトラス桁・控えめなシアン/アンバーLED */
    _drawMachineDecor(ctx, rng, W, H, bandCount, accent) {
        const steel = '#1A1E24';
        const steelDark = '#111418';
        const lamp = '#251C0C';
        for (let b = 0; b < bandCount - 1; b++) {
            const gapY = ((b + 1) / bandCount) * H;
            // 配管: 太さ12 + 上辺ハイライト＋継ぎ手
            ctx.fillStyle = steel;
            ctx.fillRect(0, gapY - 6, W, 12);
            ctx.fillStyle = withAlpha(accent.glow, 0.12);
            ctx.fillRect(0, gapY - 6, W, 1.5);
            ctx.fillStyle = steelDark;
            for (let x = 0; x < W; x += 96) ctx.fillRect(x, gapY - 9, 8, 18);

            // 隔壁パネル（面取り枠＋控えめなスリット光）
            for (let x = 0; x < W; x += 192) {
                if (rng.next() < 0.45) continue;
                ctx.fillStyle = steelDark;
                ctx.fillRect(x + 20, gapY + 14, 120, 42);
                ctx.fillStyle = steel;
                ctx.fillRect(x + 24, gapY + 18, 112, 34);
                ctx.fillStyle = withAlpha(accent.glow, 0.18);
                ctx.fillRect(x + 30, gapY + 22, 26, 2);
                ctx.fillStyle = withAlpha(accent.crystal, 0.20);
                ctx.fillRect(x + 122, gapY + 42, 6, 3);
            }

            // 桁: 縦柱＋斜めブレース
            ctx.fillStyle = steel;
            for (let x = 48; x < W; x += 256) {
                ctx.fillRect(x, gapY - 64, 10, 128);
                ctx.fillStyle = withAlpha('#8AB8E8', 0.12);
                ctx.fillRect(x, gapY - 64, 2, 128);
                ctx.fillStyle = steel;
            }

            // ランプ列（控えめな輝度で要塞ギミックの視認性を保護）
            for (let x = 32; x < W; x += 64) {
                ctx.fillStyle = lamp;
                ctx.fillRect(x, gapY - 20, 4, 4);
                ctx.fillStyle = (x % 128 === 32)
                    ? withAlpha(accent.glow, 0.28)
                    : withAlpha(accent.crystal, 0.26);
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

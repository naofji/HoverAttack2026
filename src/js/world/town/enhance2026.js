// ============================================
// enhance2026 - 町・木々・植物・つらら・工場・要塞基地の 2026 年版 HD-2D 質感強化
// ============================================
//
// Town が各建物・木・植物をオフスクリーン canvas へ paintParts() で焼いた直後に呼ぶ。
// 既存の当たり判定（cells）・支え（anchors）・寸法・乱数消費・paintParts の fillRect/fill
// 契約を一切変えず、globalCompositeOperation = 'source-atop' によって既存ピクセルの輪郭の
// 内側だけへ立体シェーディング・窓反射・リベット・葉脈・水滴・雪晶・透光氷柱を重ねる。
//
// fillRect を一切使わずパス塗り（fill / stroke）のみで行うため、town-draw.test.js などの
// fillRect カウント契約にも干渉しない。Node の PixelCanvas のようにグラデーション未実装の
// コンテキストでは安全に何もしない。

import {
    CHUNK, MAT_ADOBE, MAT_WOOD, MAT_METAL, MAT_EXPLOSIVE, MAT_CONCRETE,
} from './chunks.js';
import {
    TOWN_DETAIL_COLORS, FACTORY_DETAIL_COLORS, FORTRESS_BASE_DETAIL_COLORS,
    FORTRESS_BASE_COLORS,
} from './palette.js';

/** 決定論的な 0..1 ハッシュ（game.rng を消費せず座標・ID から模様を決める） */
function hash01(a, b, c = 0) {
    let h = Math.imul((a * 73856093) ^ (b * 19349663) ^ (c * 83492791), 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    return (h >>> 0) / 0xFFFFFFFF;
}

/** 矩形パスを多角形塗り（fillRect を使わないことで既存テスト契約と干渉させない） */
function fillPolyRect(ctx, x, y, w, h) {
    if (w <= 0 || h <= 0) return;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
}

/** 建物の種別（つらら / 雪の木 / 植物 / 3面の町 / 6面の工場・基地 / 7面の要塞基地）を判定する */
function classifySpec(spec) {
    if (spec.brittle || spec.kind === 'icicle') return 'icicle';
    if (spec.flora === 'snow') return 'snowTree';
    if (spec.soft) return 'plant';
    if (spec.style === 'K' || spec.style === 'H') return 'fortress';
    if (spec.style === 'B' || spec.style === 'F') return 'factory';
    return 'town';
}

/**
 * 建物のオフスクリーン canvas に 2026 年版 HD-2D サーフェス質感を焼き込む。
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} spec
 */
export function enhanceBuildingCanvas(ctx, spec) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.createLinearGradient !== 'function'
        || typeof ctx.beginPath !== 'function') {
        return;
    }
    const w = spec.w || 0;
    const h = spec.h || 0;
    if (w <= 0 || h <= 0) return;

    const category = classifySpec(spec);
    ctx.save();
    // 既存ピクセルの輪郭の内側だけに描き込む（透明領域へ 1px もはみ出さない）
    ctx.globalCompositeOperation = 'source-atop';

    if (category === 'icicle') {
        _enhanceIcicle(ctx, spec, w, h);
    } else if (category === 'snowTree') {
        _enhanceSnowTree(ctx, spec, w, h);
    } else if (category === 'plant') {
        _enhancePlant(ctx, spec, w, h);
    } else if (category === 'fortress') {
        _enhanceFortress(ctx, spec, w, h);
    } else if (category === 'factory') {
        _enhanceFactory(ctx, spec, w, h);
    } else {
        _enhanceTown(ctx, spec, w, h);
    }

    ctx.restore();
}

/** 5面・つらら: 氷柱内部の透光クリスタルグラデーション＋プリズム反射筋 */
function _enhanceIcicle(ctx, spec, w, h) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(30, 85, 140, 0.28)');
    grad.addColorStop(0.45, 'rgba(170, 232, 255, 0.22)');
    grad.addColorStop(0.85, 'rgba(235, 250, 255, 0.44)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.58)');
    ctx.fillStyle = grad;
    fillPolyRect(ctx, 0, 0, w, h);

    // 左斜め上からのシャープな氷面ハイライト＆斜めプリズム帯
    const cx = spec.footX ?? (w / 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.moveTo(cx - 2.2, 2);
    ctx.lineTo(cx - 0.6, 2);
    ctx.lineTo(cx - 0.2, h - 2);
    ctx.lineTo(cx - 1.1, h - 2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(225, 248, 255, 0.45)';
    ctx.lineWidth = 1;
    for (let y = 8; y < h - 6; y += 10) {
        ctx.beginPath();
        ctx.moveTo(cx - 4, y + 2);
        ctx.lineTo(cx + 3, y - 2);
        ctx.stroke();
    }
}

/** 5面・雪の木（針葉樹・枯れ木）: 冷たい氷青スカイライト・接地陰影・氷晶きらめき */
function _enhanceSnowTree(ctx, spec, w, h) {
    // 左上からの冷たい雪洞スカイライト〜右下への深い常緑シャドウ
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(220, 244, 255, 0.24)');
    grad.addColorStop(0.42, 'rgba(180, 220, 245, 0.04)');
    grad.addColorStop(0.82, 'rgba(8, 22, 34, 0.26)');
    grad.addColorStop(1, 'rgba(4, 14, 24, 0.42)');
    ctx.fillStyle = grad;
    fillPolyRect(ctx, 0, 0, w, h);

    // 上部リムの霜ハイライト
    const topRim = ctx.createLinearGradient(0, 0, 0, Math.min(18, h * 0.4));
    topRim.addColorStop(0, 'rgba(240, 252, 255, 0.28)');
    topRim.addColorStop(1, 'rgba(240, 252, 255, 0)');
    ctx.fillStyle = topRim;
    fillPolyRect(ctx, 0, 0, w, Math.min(18, h * 0.4));

    // 雪面に点在する繊細な氷晶スパークル（source-atop でシルエット内のみ光る）
    const seed = Math.round((spec.x || 0) * 13 + (spec.y || 0) * 7 + w * 31);
    const count = Math.min(14, Math.max(4, Math.floor((w * h) / 140)));
    ctx.fillStyle = 'rgba(245, 253, 255, 0.55)';
    for (let i = 0; i < count; i++) {
        const sx = 2 + hash01(seed, i, 1) * (w - 4);
        const sy = 2 + hash01(seed, i, 2) * (h - 8);
        ctx.beginPath();
        ctx.arc(sx, sy, 0.85, 0, Math.PI * 2);
        ctx.fill();
    }
}

/** 4面・苔とシダ・垂れ蔓: 木漏れ日透光グラデーション・葉脈光沢・洞窟の水滴きらめき */
function _enhancePlant(ctx, spec, w, h) {
    // 上方からの柔らかな黄緑透光＋根元の深い湿潤シャドウ
    const grad = ctx.createLinearGradient(0, 0, w * 0.65, h);
    grad.addColorStop(0, 'rgba(175, 235, 110, 0.24)');
    grad.addColorStop(0.45, 'rgba(110, 190, 80, 0.04)');
    grad.addColorStop(1, 'rgba(4, 18, 8, 0.40)');
    ctx.fillStyle = grad;
    fillPolyRect(ctx, 0, 0, w, h);

    // 葉先の微かなバイオルミネッセンス調エメラルドリム
    if (spec.kind === 'vine') {
        const vGrad = ctx.createLinearGradient(0, 0, 0, h);
        vGrad.addColorStop(0, 'rgba(6, 20, 10, 0.34)');
        vGrad.addColorStop(0.6, 'rgba(60, 210, 150, 0.08)');
        vGrad.addColorStop(1, 'rgba(120, 245, 195, 0.24)');
        ctx.fillStyle = vGrad;
        fillPolyRect(ctx, 0, 0, w, h);
    }

    // 湿った洞窟の朝露・水滴ハイライト（決定論的配置、輪郭内のみ描画）
    const seed = Math.round((spec.x || 0) * 17 + (spec.y || 0) * 11 + h * 29);
    const drops = Math.min(10, Math.max(3, Math.floor((w * h) / 170)));
    for (let i = 0; i < drops; i++) {
        const dx = 2 + hash01(seed, i, 3) * (w - 4);
        const dy = 2 + hash01(seed, i, 4) * (h - 6);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(140, 250, 235, 0.42)' : 'rgba(220, 255, 185, 0.38)';
        ctx.beginPath();
        ctx.arc(dx, dy, 0.9, 0, Math.PI * 2);
        ctx.fill();
    }
}

/** 3面・日干し煉瓦の塔＆坑道の木造町: 温かい方向光・漆喰/煉瓦目地・窓灯りグロー・爆発物光沢 */
function _enhanceTown(ctx, spec, w, h) {
    // 全体立体照明（左上から温かい地熱光、右下へ深い影）
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(255, 224, 170, 0.20)');
    grad.addColorStop(0.45, 'rgba(255, 200, 130, 0.02)');
    grad.addColorStop(1, 'rgba(14, 8, 4, 0.38)');
    ctx.fillStyle = grad;
    fillPolyRect(ctx, 0, 0, w, h);

    // 足元の接地アンビエントオクルージョン
    const aoH = Math.min(10, h * 0.28);
    const ao = ctx.createLinearGradient(0, h - aoH, 0, h);
    ao.addColorStop(0, 'rgba(12, 6, 2, 0)');
    ao.addColorStop(1, 'rgba(12, 6, 2, 0.38)');
    ctx.fillStyle = ao;
    fillPolyRect(ctx, 0, h - aoH, w, aoH);

    // パーツ単位の細部描き込み（煉瓦目地・木目・金属屋根ハイライト・窓灯り・爆発物）
    const seed = Math.round((spec.x || 0) * 7 + (spec.y || 0) * 13);
    for (let idx = 0; idx < (spec.parts || []).length; idx++) {
        const p = spec.parts[idx];
        if (!p.color || p.rings) continue;

        if (p.color === TOWN_DETAIL_COLORS.winLit || p.color === TOWN_DETAIL_COLORS.lantern) {
            // 窓の灯り・ランタン: 中心を明るく抜いて外壁へ柔らかな暖色ハローを落とす
            const cx = p.x + p.w / 2;
            const cy = p.y + p.h / 2;
            if (typeof ctx.createRadialGradient === 'function') {
                const gr = Math.max(p.w, p.h) * 2.1;
                const lg = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, gr);
                lg.addColorStop(0, 'rgba(255, 210, 120, 0.55)');
                lg.addColorStop(0.45, 'rgba(220, 125, 45, 0.22)');
                lg.addColorStop(1, 'rgba(180, 80, 20, 0)');
                ctx.fillStyle = lg;
                ctx.beginPath();
                ctx.arc(cx, cy, gr, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = 'rgba(255, 232, 165, 0.72)';
            fillPolyRect(ctx, p.x + 0.6, p.y + 0.6, Math.max(1, p.w - 1.2), Math.max(1, p.h - 1.2));
        } else if (p.color === TOWN_DETAIL_COLORS.winDark && p.w >= 3 && p.h >= 4) {
            // 暗い窓・戸口: 上縁に深い庇の影＋下端に石枠ハイライト
            ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1.2);
            ctx.fillStyle = 'rgba(200, 170, 125, 0.22)';
            fillPolyRect(ctx, p.x, p.y + p.h - 0.8, p.w, 0.8);
        } else if (p.mat === MAT_ADOBE && p.w >= 12 && p.h >= 4) {
            // 日干し煉瓦の石積み目地と上辺ハイライト
            ctx.fillStyle = 'rgba(255, 230, 185, 0.14)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1);
            ctx.fillStyle = 'rgba(35, 20, 8, 0.22)';
            for (let bx = p.x + ((idx % 2) * 4 + 3); bx < p.x + p.w - 2; bx += 8) {
                fillPolyRect(ctx, bx, p.y, 0.8, p.h);
            }
        } else if (p.mat === MAT_WOOD && p.w >= 12 && p.h >= 8) {
            // 木造壁の上端庇影＆板の立体ハイライト
            ctx.fillStyle = 'rgba(20, 10, 4, 0.34)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1.8);
            ctx.fillStyle = 'rgba(235, 190, 130, 0.14)';
            for (let wx = p.x + 1; wx < p.x + p.w - 2; wx += 4) {
                fillPolyRect(ctx, wx, p.y + 2, 0.8, p.h - 2);
            }
        } else if (p.mat === MAT_METAL && p.w >= 8) {
            // トタン・鉄屋根の金属リムハイライト
            ctx.fillStyle = 'rgba(245, 230, 205, 0.28)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1.1);
        } else if (p.mat === MAT_EXPLOSIVE && p.w >= 4 && p.h >= 4) {
            // 爆発物（ドラム缶・油壺等）: 円筒縦ハイライトで視認性と立体感を強化
            ctx.fillStyle = 'rgba(255, 220, 200, 0.34)';
            fillPolyRect(ctx, p.x + 1, p.y + 1, Math.max(1, p.w * 0.22), Math.max(1, p.h - 2));
            if (hash01(seed, idx, 5) > 0.3) {
                ctx.fillStyle = 'rgba(30, 8, 4, 0.28)';
                fillPolyRect(ctx, p.x + p.w - 1.5, p.y, 1.5, p.h);
            }
        }
    }
}

/** 6面・工場＆軍事基地: ボトムズ重工業メタリック・斜めガラス反射・ハザード縞・オイルウェザリング */
function _enhanceFactory(ctx, spec, w, h) {
    // 全体の重厚な工業メタリック勾配＋下部の煤/オイル汚れ
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(230, 240, 255, 0.22)');
    grad.addColorStop(0.45, 'rgba(200, 215, 230, 0.02)');
    grad.addColorStop(1, 'rgba(10, 14, 20, 0.44)');
    ctx.fillStyle = grad;
    fillPolyRect(ctx, 0, 0, w, h);

    const grimeH = Math.min(12, h * 0.3);
    const grime = ctx.createLinearGradient(0, h - grimeH, 0, h);
    grime.addColorStop(0, 'rgba(12, 10, 8, 0)');
    grime.addColorStop(1, 'rgba(12, 10, 8, 0.42)');
    ctx.fillStyle = grime;
    fillPolyRect(ctx, 0, h - grimeH, w, grimeH);

    for (const p of spec.parts || []) {
        if (!p.color || p.rings) continue;

        if (p.color === FACTORY_DETAIL_COLORS.glass) {
            // 制御室・工場窓: 斜めのガラス反射ハイライト＆暗枠
            ctx.fillStyle = 'rgba(185, 230, 255, 0.42)';
            ctx.beginPath();
            ctx.moveTo(p.x + 1, p.y + p.h);
            ctx.lineTo(p.x + Math.min(p.w, 4), p.y);
            ctx.lineTo(p.x + Math.min(p.w, 6), p.y);
            ctx.lineTo(p.x + 2.6, p.y + p.h);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = 'rgba(10, 22, 34, 0.45)';
            fillPolyRect(ctx, p.x, p.y, p.w, 0.9);
        } else if (p.color === FACTORY_DETAIL_COLORS.lamp) {
            // 工業灯・探照灯: 中心白熱＆周囲アンバー反射
            const cx = p.x + p.w / 2;
            const cy = p.y + p.h / 2;
            if (typeof ctx.createRadialGradient === 'function') {
                const gr = Math.max(p.w, p.h) * 2.4;
                const lg = ctx.createRadialGradient(cx, cy, 0.4, cx, cy, gr);
                lg.addColorStop(0, 'rgba(255, 220, 140, 0.62)');
                lg.addColorStop(0.5, 'rgba(225, 130, 45, 0.24)');
                lg.addColorStop(1, 'rgba(200, 90, 20, 0)');
                ctx.fillStyle = lg;
                ctx.beginPath();
                ctx.arc(cx, cy, gr, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = 'rgba(255, 240, 195, 0.78)';
            fillPolyRect(ctx, p.x + 0.5, p.y + 0.5, Math.max(1, p.w - 1), Math.max(1, p.h - 1));
        } else if (p.color === FACTORY_DETAIL_COLORS.hazard && p.w >= 6) {
            // 警戒ハザード帯に斜め黒ストライプを追加
            ctx.fillStyle = 'rgba(16, 18, 22, 0.62)';
            for (let hx = p.x; hx < p.x + p.w; hx += 4) {
                ctx.beginPath();
                ctx.moveTo(hx, p.y + p.h);
                ctx.lineTo(hx + 1.6, p.y);
                ctx.lineTo(Math.min(p.x + p.w, hx + 3.0), p.y);
                ctx.lineTo(Math.min(p.x + p.w, hx + 1.4), p.y + p.h);
                ctx.closePath();
                ctx.fill();
            }
        } else if (p.color === FACTORY_DETAIL_COLORS.gauge) {
            // 圧力計・操作計器のガラス光沢＆赤い針
            ctx.fillStyle = 'rgba(235, 245, 255, 0.45)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1);
            ctx.fillStyle = 'rgba(230, 75, 55, 0.78)';
            fillPolyRect(ctx, p.x + p.w * 0.5, p.y + 1, 1, Math.max(1, p.h - 2));
        } else if (p.mat === MAT_EXPLOSIVE && p.w >= 4 && p.h >= 6) {
            // 紫の化学タンク・ボンベ・ドラム缶の円筒ハイライト
            ctx.fillStyle = 'rgba(245, 215, 255, 0.36)';
            fillPolyRect(ctx, p.x + 1, p.y + 1, Math.max(1, p.w * 0.24), p.h - 2);
            ctx.fillStyle = 'rgba(28, 6, 48, 0.36)';
            fillPolyRect(ctx, p.x + p.w - 1.5, p.y, 1.5, p.h);
        } else if (p.mat === MAT_METAL && p.w >= 8 && p.h >= 8) {
            // 金属筐体の上辺エッジハイライト＆四隅リベット
            ctx.fillStyle = 'rgba(235, 245, 255, 0.28)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1.2);
            ctx.fillStyle = 'rgba(12, 18, 26, 0.52)';
            fillPolyRect(ctx, p.x + 1.2, p.y + 1.8, 1.2, 1.2);
            fillPolyRect(ctx, p.x + p.w - 2.4, p.y + 1.8, 1.2, 1.2);
            if (p.h >= 12) {
                fillPolyRect(ctx, p.x + 1.2, p.y + p.h - 2.6, 1.2, 1.2);
                fillPolyRect(ctx, p.x + p.w - 2.4, p.y + p.h - 2.6, 1.2, 1.2);
            }
        } else if (p.mat === MAT_CONCRETE && p.w >= 16 && p.h >= 12) {
            // コンクリート棟の横目地＆型枠Pコン穴ドット
            ctx.fillStyle = 'rgba(240, 242, 238, 0.16)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1.2);
            ctx.fillStyle = 'rgba(20, 22, 24, 0.28)';
            for (let cy = p.y + 8; cy < p.y + p.h - 2; cy += 8) {
                fillPolyRect(ctx, p.x, cy, p.w, 0.8);
                for (let cx = p.x + 4; cx < p.x + p.w - 3; cx += 8) {
                    fillPolyRect(ctx, cx, cy - 3.5, 1, 1);
                }
            }
        }
    }
}

/** 7面・要塞基地: 冷たいチタン鋼立体シェーディング・シアン制御窓・エメラルド信号灯・研究室光沢 */
function _enhanceFortress(ctx, spec, w, h) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(215, 240, 255, 0.28)');
    grad.addColorStop(0.45, 'rgba(155, 200, 240, 0.04)');
    grad.addColorStop(1, 'rgba(8, 14, 28, 0.46)');
    ctx.fillStyle = grad;
    fillPolyRect(ctx, 0, 0, w, h);

    for (const p of spec.parts || []) {
        if (!p.color || p.rings) continue;

        if (p.color === FORTRESS_BASE_DETAIL_COLORS.signal) {
            // エメラルド信号灯・研究室インジケーター
            const cx = p.x + p.w / 2;
            const cy = p.y + p.h / 2;
            if (typeof ctx.createRadialGradient === 'function') {
                const gr = Math.max(p.w, p.h) * 2.8;
                const lg = ctx.createRadialGradient(cx, cy, 0.3, cx, cy, gr);
                lg.addColorStop(0, 'rgba(140, 255, 200, 0.72)');
                lg.addColorStop(0.5, 'rgba(45, 205, 130, 0.28)');
                lg.addColorStop(1, 'rgba(20, 150, 95, 0)');
                ctx.fillStyle = lg;
                ctx.beginPath();
                ctx.arc(cx, cy, gr, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = 'rgba(220, 255, 238, 0.82)';
            fillPolyRect(ctx, p.x, p.y, p.w, p.h);
        } else if (p.color === FORTRESS_BASE_DETAIL_COLORS.glass) {
            // 司令塔・研究室の冷たいシアン制御窓反射
            ctx.fillStyle = 'rgba(130, 225, 255, 0.45)';
            ctx.beginPath();
            ctx.moveTo(p.x + 1, p.y + p.h);
            ctx.lineTo(p.x + Math.min(p.w, 4), p.y);
            ctx.lineTo(p.x + Math.min(p.w, 6.5), p.y);
            ctx.lineTo(p.x + 3.2, p.y + p.h);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = 'rgba(8, 20, 36, 0.42)';
            fillPolyRect(ctx, p.x, p.y, p.w, 0.9);
        } else if (FORTRESS_BASE_COLORS.lab.includes(p.color) && p.w >= 12 && p.h >= 12) {
            // 研究室のクリーンホワイト金属パネル高光沢＆シアン縁ライン
            ctx.fillStyle = 'rgba(245, 252, 255, 0.34)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1.6);
            ctx.fillStyle = 'rgba(65, 195, 255, 0.22)';
            fillPolyRect(ctx, p.x + 2, p.y + p.h - 2, p.w - 4, 1);
        } else if (p.mat === MAT_METAL && p.w >= 8 && p.h >= 8) {
            // 要塞金属パネルの面取りリムハイライト＆角リベット
            ctx.fillStyle = 'rgba(210, 235, 255, 0.32)';
            fillPolyRect(ctx, p.x, p.y, p.w, 1.2);
            ctx.fillStyle = 'rgba(10, 18, 30, 0.48)';
            fillPolyRect(ctx, p.x + 1.2, p.y + 1.8, 1.2, 1.2);
            fillPolyRect(ctx, p.x + p.w - 2.4, p.y + 1.8, 1.2, 1.2);
        }
    }
}

/**
 * 建物の spec.parts から、動的に揺らぐ／明滅する小さなライト点（窓灯り・ランタン・信号灯）を抽出する。
 * 壊れたかけらの明かりは描画時に自動で消えるよう、セル座標 k も保持する。
 * @param {object} spec
 * @param {number} cw
 * @param {number} ch
 * @returns {Array<{lx:number, ly:number, k:number, r:number, color:string, mode:'warm'|'signal', phase:number}>}
 */
export function extractBuildingLights(spec, cw, ch) {
    const out = [];
    const parts = spec.parts || [];
    for (let idx = 0; idx < parts.length; idx++) {
        const p = parts[idx];
        if (!p.color || p.rings) continue;
        let mode = null;
        if (p.color === TOWN_DETAIL_COLORS.winLit || p.color === TOWN_DETAIL_COLORS.lantern
            || p.color === FACTORY_DETAIL_COLORS.lamp) {
            mode = 'warm';
        } else if (p.color === FORTRESS_BASE_DETAIL_COLORS.signal) {
            mode = 'signal';
        }
        if (!mode) continue;

        const lx = p.x + p.w / 2;
        const ly = p.y + p.h / 2;
        const ci = Math.min(cw - 1, Math.max(0, Math.floor(lx / CHUNK)));
        const cj = Math.min(ch - 1, Math.max(0, Math.floor(ly / CHUNK)));
        out.push({
            lx,
            ly,
            k: cj * cw + ci,
            r: mode === 'signal' ? 7 : Math.max(6, Math.max(p.w, p.h) * 2.2),
            mode,
            phase: hash01(Math.round(spec.x || 0), Math.round(spec.y || 0), idx) * Math.PI * 2,
        });
        if (out.length >= 6) break;   // 1棟あたりの負荷を抑える
    }
    return out;
}

// 建物の窓灯り・信号灯の動的ライト用スプライトキャッシュ（ブラウザ環境のみ作成）。
// 町並みでライトが多数並ぶ場面でも、毎フレームの createRadialGradient 生成をゼロにする。
const BUILDING_LIGHT_PX = 32;
let buildingLightSprites = null;

function getBuildingLightSprite(mode) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    if (!buildingLightSprites) {
        const make = (stops) => {
            const cv = document.createElement('canvas');
            cv.width = BUILDING_LIGHT_PX;
            cv.height = BUILDING_LIGHT_PX;
            const g = cv.getContext('2d');
            if (!g || typeof g.createRadialGradient !== 'function') return null;
            const half = BUILDING_LIGHT_PX / 2;
            const grad = g.createRadialGradient(half, half, 0.5, half, half, half);
            for (const [o, col] of stops) grad.addColorStop(o, col);
            g.fillStyle = grad;
            g.fillRect(0, 0, BUILDING_LIGHT_PX, BUILDING_LIGHT_PX);
            return cv;
        };
        buildingLightSprites = {
            signal: make([[0, 'rgba(110, 255, 195, 0.42)'], [0.5, 'rgba(40, 210, 130, 0.16)'], [1, 'rgba(20, 150, 90, 0)']]),
            warm: make([[0, 'rgba(255, 200, 110, 0.34)'], [0.5, 'rgba(220, 115, 35, 0.14)'], [1, 'rgba(180, 70, 15, 0)']]),
        };
    }
    return mode === 'signal' ? buildingLightSprites.signal : buildingLightSprites.warm;
}

/**
 * 建物上の生きているライト点を微細に揺らめかせて描く（Town.draw から呼ぶ）。
 * ブラウザ環境ではキャッシュ済みスプライトを drawImage で描き、Node 環境では arc + fill にフォールバックする。
 */
export function drawBuildingLights(ctx, b, shakeX, tick) {
    if (!b.lights || b.lights.length === 0) return;
    const canSprite = typeof ctx.drawImage === 'function' && getBuildingLightSprite('warm') !== null;
    if (!canSprite && (typeof ctx.createRadialGradient !== 'function' || typeof ctx.arc !== 'function')) return;

    const prevComp = ctx.globalCompositeOperation;
    const prevAlpha = ctx.globalAlpha;
    ctx.globalCompositeOperation = 'lighter';
    for (const lt of b.lights) {
        if (!b.cells[lt.k]) continue;   // 壊れたかけらの明かりは消える
        const wx = b.x + shakeX + lt.lx;
        const wy = b.y + lt.ly;
        const pulse = lt.mode === 'signal'
            ? (0.35 + 0.65 * Math.max(0, Math.sin(tick * 0.08 + lt.phase)))
            : (0.68 + 0.32 * Math.sin(tick * 0.05 + lt.phase));
        const a = b.alpha * pulse;
        if (canSprite) {
            const sprite = getBuildingLightSprite(lt.mode);
            ctx.globalAlpha = a;
            ctx.drawImage(sprite, wx - lt.r, wy - lt.r, lt.r * 2, lt.r * 2);
            continue;
        }
        const g = ctx.createRadialGradient(wx, wy, 0.4, wx, wy, lt.r);
        if (lt.mode === 'signal') {
            g.addColorStop(0, `rgba(110, 255, 195, ${0.42 * a})`);
            g.addColorStop(0.5, `rgba(40, 210, 130, ${0.16 * a})`);
            g.addColorStop(1, 'rgba(20, 150, 90, 0)');
        } else {
            g.addColorStop(0, `rgba(255, 200, 110, ${0.34 * a})`);
            g.addColorStop(0.5, `rgba(220, 115, 35, ${0.14 * a})`);
            g.addColorStop(1, 'rgba(180, 70, 15, 0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, lt.r, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = prevAlpha;
    ctx.globalCompositeOperation = prevComp;
}

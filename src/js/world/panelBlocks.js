// ============================================
// 7面の要塞のパネル（金属・装甲板）の絵。純関数で、ctx に fillRect しか使わない。
// Map._drawPanelBlock が露出・焼け・ダメージを集めて渡す。tools/render-fortress-scene.mjs が
// PixelCanvas（fillRect しか持たない）で同じ関数を描けるように、clip や stroke は使わない。
//
// 以前の金属は _drawPolishedBlock（装甲の絵）を流用していて、**1タイルごとに4辺すべてへ面取りが付く**ため、
// 並べるとボタンの格子に見えた（床は1枚の板、壁は継ぎ目のある板に見えてほしい）。
// そこで岩（_drawRockyBlock）と同じく**空洞に面した辺だけ**を面取りし、タイル同士の接合部は
// 継ぎ目の線にする。壊れて露出が変わると隣が描き直される（invalidateTileRegion）ので、
// 穴の縁には自然に面取りが付く。
// ============================================

import { METAL_HEAT_GLOSS_LOSS } from '../utils/Constants.js';
import { SHAPE_FULL, shapeContainsPoint } from '../utils/tileShape.js';

/**
 * 7面の施設エリアの斜面（タイルの形）で描くための ctx の包み。fillRect を画素の行ごとに、形の中の区間だけへ
 * 切り詰めて渡す。clip を使わないのは PixelCanvas（tools/render-fortress-scene.mjs）でも同じ絵にするため。
 * 斜辺は45度なので、画素の中心で形に入るかを見れば判定（shapeContainsPoint）と1画素以内で一致する。
 * 塗り終えたら edgeLight() で斜辺の縁（すぐ上が形の外の画素）に明るい線を引く（光は左上から）
 */
function shapedCtx(ctx, x, y, S, code) {
    // 行ごとの [列の始まり, 終わり) の区間。45度の三角の組み合わせなので、1行に区間は高々2つ
    const spans = [];
    for (let ly = 0; ly < S; ly++) {
        const row = [];
        let start = -1;
        for (let lx = 0; lx <= S; lx++) {
            const inside = lx < S && shapeContainsPoint(code, lx + 0.5, ly + 0.5);
            if (inside && start < 0) start = lx;
            if (!inside && start >= 0) { row.push([start, lx]); start = -1; }
        }
        spans.push(row);
    }
    return {
        get fillStyle() { return ctx.fillStyle; },
        set fillStyle(v) { ctx.fillStyle = v; },
        fillRect(rx, ry, w, h) {
            const y0 = Math.max(0, Math.floor(ry - y)), y1 = Math.min(S, Math.floor(ry - y) + Math.ceil(h));
            const x0 = Math.floor(rx - x), x1 = x0 + Math.ceil(w);
            for (let ly = y0; ly < y1; ly++) {
                for (const [a, b] of spans[ly]) {
                    const s = Math.max(a, x0), e = Math.min(b, x1);
                    if (e > s) ctx.fillRect(x + s, y + ly, e - s, 1);
                }
            }
        },
        /** 斜辺の縁。上が形の外なら明るく、下が形の外なら暗く（今のパネルの面取りと同じ向きの光） */
        edgeLight(alpha) {
            const inside = (lx, ly) => ly >= 0 && ly < S && spans[ly].some(([a, b]) => lx >= a && lx < b);
            for (let ly = 0; ly < S; ly++) {
                for (const [a, b] of spans[ly]) {
                    for (let lx = a; lx < b; lx++) {
                        if (ly > 0 && !inside(lx, ly - 1)) {
                            ctx.fillStyle = `rgba(255,255,255,${a3(alpha)})`; ctx.fillRect(x + lx, y + ly, 1, 1);
                        } else if (ly < S - 1 && !inside(lx, ly + 1)) {
                            ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x + lx, y + ly, 1, 1);
                        }
                    }
                }
            }
        },
    };
}
const a3 = (alpha) => alpha.toFixed(3);

/** shape が斜面なら形で切り詰める ctx を、四角ならそのままの ctx を返す */
function forShape(ctx, x, y, S, shape) {
    return shape !== undefined && shape !== SHAPE_FULL ? shapedCtx(ctx, x, y, S, shape) : null;
}

// 板の長さ（タイル数）。継ぎ目は横方向だけ、この間隔で段違いに入れる（レンガ積み）。
// 縦方向はタイルの境ごとに必ず入れる。壁が2枚幅でも床が1枚高でも「板の寸法」がタイルより細かくならず、
// 同じ列を上へ辿ったとき継ぎ目が揃わない（＝格子に戻らない）ことが要点
const PLATE_LEN = 2;

/** タイル (r, c) の左辺が板の継ぎ目か（左隣が空洞でないときだけ意味を持つ）。段違い: 行が変わるごとに半枚ずれる */
export function plateBreaksLeft(r, c) {
    return (c + r) % PLATE_LEN === 0;
}

/** タイル座標から決まる決定論的な乱数 i 番目（毎フレーム同一値。_drawRockyBlock と同じ流儀） */
export function tileRng(r, c) {
    const seed = (r * 7919 + c * 104729) | 0;
    return (i) => {
        let h = Math.imul((seed ^ Math.imul(i, 2654435761)) | 0, 0x9e3779b9) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
        return (h >>> 0) / 0xFFFFFFFF;
    };
}

const a = (alpha) => alpha.toFixed(3);

/**
 * 金属パネル。光る素材なので焼けると艶が飛ぶ（gloss）。ひび割れは描かない。
 * exp: 空洞に面している辺 {t, b, l, r}。seamLeft: 左隣と板が分かれる継ぎ目を引くか
 * （左隣が空洞のときは exp.l の面取りになるので引かない）
 */
export function drawMetalPanel(ctx0, x, y, S, { fill, exp, seamLeft, heat, rng, shape }) {
    const shaped = forShape(ctx0, x, y, S, shape);
    const ctx = shaped || ctx0;
    const gloss = 1 - heat * METAL_HEAT_GLOSS_LOSS;

    ctx.fillStyle = fill;
    ctx.fillRect(x, y, S, S);

    // 板ごとの明るさのむら（同じ板の継ぎ目の内側は同じ値にならないよう、タイルごとに引く）
    const v = rng(1);
    ctx.fillStyle = v < 0.35 ? 'rgba(0,0,0,0.07)' : v > 0.7 ? `rgba(255,255,255,${a(0.06 * gloss)})` : 'rgba(0,0,0,0)';
    ctx.fillRect(x, y, S, S);

    // 圧延の筋（細い横線）＋2026年版 斜めメタリック光沢バンド（fillRectのみで立体金属感）
    for (let i = 0; i < 2; i++) {
        const ly = y + 3 + Math.floor(rng(10 + i) * (S - 6));
        ctx.fillStyle = `rgba(255,255,255,${a((0.06 + rng(12 + i) * 0.06) * gloss)})`;
        ctx.fillRect(x + 1, ly, S - 2, 1);
    }
    // 斜め反射の微細階段ハイライト（焼けると艶と一緒に落ちる）
    ctx.fillStyle = `rgba(205,235,255,${a(0.10 * gloss)})`;
    ctx.fillRect(x + 2, y + 3, 4, 2);
    ctx.fillRect(x + 5, y + 5, 4, 2);
    ctx.fillRect(x + 8, y + 7, 4, 2);
    ctx.fillStyle = 'rgba(0,8,20,0.14)';
    ctx.fillRect(x + 2, y + S - 5, S - 4, 2);

    // 継ぎ目（板と板の溝）。暗い線とその隣の明るい線で、凹んだ溝に見せる
    if (!exp.t) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x, y, S, 1);
        ctx.fillStyle = `rgba(255,255,255,${a(0.14 * gloss)})`; ctx.fillRect(x, y + 1, S, 1);
    }
    if (!exp.l && seamLeft) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x, y, 1, S);
        ctx.fillStyle = `rgba(255,255,255,${a(0.14 * gloss)})`; ctx.fillRect(x + 1, y, 1, S);
    }

    // 空洞に面した辺の面取り（光は左上から）
    if (exp.t) {
        ctx.fillStyle = `rgba(255,255,255,${a(0.55 * gloss)})`; ctx.fillRect(x, y, S, 1);
        ctx.fillStyle = `rgba(255,255,255,${a(0.28 * gloss)})`; ctx.fillRect(x, y + 1, S, 2);
    }
    if (exp.l) {
        ctx.fillStyle = `rgba(255,255,255,${a(0.40 * gloss)})`; ctx.fillRect(x, y, 1, S);
        ctx.fillStyle = `rgba(255,255,255,${a(0.18 * gloss)})`; ctx.fillRect(x + 1, y, 1, S);
    }
    if (exp.b) {
        ctx.fillStyle = 'rgba(0,0,0,0.30)'; ctx.fillRect(x, y + S - 3, S, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.68)'; ctx.fillRect(x, y + S - 1, S, 1);
    }
    if (exp.r) {
        ctx.fillStyle = 'rgba(0,0,0,0.26)'; ctx.fillRect(x + S - 3, y, 2, S);
        ctx.fillStyle = 'rgba(0,0,0,0.60)'; ctx.fillRect(x + S - 1, y, 1, S);
    }

    // リベット。板の継ぎ目に沿って打つので、継ぎ目の内側（右下寄り）に置く
    const rivetX = x + (exp.r ? S - 5 : S - 4);
    const rivetY = y + (exp.b ? S - 5 : S - 4);
    rivet(ctx, rivetX, rivetY, gloss);
    if (seamLeft && !exp.l) rivet(ctx, x + 3, rivetY, gloss);
    if (shaped) shaped.edgeLight(0.55 * gloss);
}

/** 1画素の頭に、右下へ落ちる影を付けたリベット */
function rivet(ctx, rx, ry, gloss) {
    ctx.fillStyle = `rgba(255,255,255,${a(0.42 * gloss)})`; ctx.fillRect(rx, ry, 1, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(rx + 1, ry + 1, 1, 1);
}

/**
 * 装甲板（要塞の右壁＝弱点の硬い岩）。金属と見分けがつくよう**艶を出さず**、板の中央を凹ませ、
 * 四隅にボルトを打つ。被弾はひび割れ（光沢の無い鋳造・コンクリートの装甲はひびで割れる）。
 * damage: 受けたダメージ（0 = 無傷）。ひびは1回につき2本、最大4本
 */
export function drawArmorPanel(ctx0, x, y, S, { fill, exp, damage, rng, shape }) {
    const shaped = forShape(ctx0, x, y, S, shape);
    const ctx = shaped || ctx0;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, S, S);

    const v = rng(1);
    ctx.fillStyle = v < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(x, y, S, S);

    // 中央の凹み（板の面）。縁の段差＋2026年版 鋳造テクスチャ粒
    const I = 3;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + I, y + I, S - 2 * I, S - 2 * I);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(x + I, y + I, S - 2 * I, 1);
    ctx.fillRect(x + I, y + I, 1, S - 2 * I);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x + I + 1, y + I + 1, S - 2 * I - 2, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + I, y + S - I - 1, S - 2 * I, 1);
    ctx.fillRect(x + S - I - 1, y + I, 1, S - 2 * I);
    // 鋳造装甲の微細な表面グレイン
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x + 5 + Math.floor(rng(20) * 5), y + 5 + Math.floor(rng(21) * 5), 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(x + 5 + Math.floor(rng(22) * 5), y + 6 + Math.floor(rng(23) * 4), 2, 1);

    // 四隅のボルト
    for (const [bx, by] of [[x + 1, y + 1], [x + S - 3, y + 1], [x + 1, y + S - 3], [x + S - 3, y + S - 3]]) {
        ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(bx, by, 2, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.40)'; ctx.fillRect(bx + 1, by + 1, 1, 1);
    }

    // 空洞に面した辺の縁（金属ほどの面取りは付けず、暗い縁取りで厚みだけ見せる）
    if (exp.t) { ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x, y, S, 1); }
    if (exp.l) { ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, 1, S); }
    if (exp.b) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x, y + S - 2, S, 2); }
    if (exp.r) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x + S - 2, y, 2, S); }

    // ひび（折れ線ではなく fillRect の段々。PixelCanvas でも同じ絵になるよう矩形だけで引く）
    const cracks = Math.min(damage * 2, 4);
    for (let i = 0; i < cracks; i++) {
        const base = 100 + i * 4;
        let cx = x + 2 + Math.floor(rng(base) * (S - 4));
        let cy = y + 2 + Math.floor(rng(base + 1) * (S - 4));
        const dx = rng(base + 2) < 0.5 ? -1 : 1;
        ctx.fillStyle = `rgba(255,255,255,${a(0.40 + 0.08 * i)})`;
        for (let s = 0; s < 6; s++) {
            if (cx < x || cx >= x + S || cy < y || cy >= y + S) break;
            ctx.fillRect(cx, cy, 1, 1);
            cy += 1;
            if (s % 2 === 0) cx += dx;
        }
    }
    if (shaped) shaped.edgeLight(0.30);
}

/**
 * 薄い板（7面の施設エリアの通常の岩。1発で壊れる）。本物の金属（6発）と撃つ前に見分けられるよう、
 * **艶を出さない**: 圧延の筋（光る素材の決め手）とリベットを描かず、面取りのハイライトも弱くする。
 * 代わりに縞鋼板の滑り止めの点を斜めに並べ、「床に貼った板」に見せる。継ぎ目は金属と同じ規則
 */
export function drawPlatePanel(ctx0, x, y, S, { fill, exp, rng, shape }) {
    const shaped = forShape(ctx0, x, y, S, shape);
    const ctx = shaped || ctx0;

    ctx.fillStyle = fill;
    ctx.fillRect(x, y, S, S);

    const v = rng(1);
    ctx.fillStyle = v < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0)';
    ctx.fillRect(x, y, S, S);

    // 滑り止めの点（4px おき、行ごとに半分ずらす）。明暗の対で浮き出た粒に見せる
    for (let py = 2; py < S - 1; py += 4) {
        const off = (py / 4) % 2 === 0 ? 1 : 3;
        for (let px = off; px < S - 1; px += 4) {
            ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x + px, y + py, 1, 1);
            ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x + px + 1, y + py + 1, 1, 1);
        }
    }

    // 継ぎ目（金属より浅い溝）
    if (!exp.t) {
        ctx.fillStyle = 'rgba(0,0,0,0.40)'; ctx.fillRect(x, y, S, 1);
    }
    if (!exp.l && plateBreaksLeft(Math.floor(y / S), Math.floor(x / S))) {
        ctx.fillStyle = 'rgba(0,0,0,0.40)'; ctx.fillRect(x, y, 1, S);
    }

    // 空洞に面した辺（ハイライトは金属の半分以下＝艶が無い）
    if (exp.t) { ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x, y, S, 1); }
    if (exp.l) { ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x, y, 1, S); }
    if (exp.b) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x, y + S - 1, S, 1); }
    if (exp.r) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x + S - 1, y, 1, S); }

    if (shaped) shaped.edgeLight(0.30);
}

// ============================================
// 地底湖（4面）の描画
// ============================================
//
// 水タイルは地形キャッシュと同じ大きさのオフスクリーン canvas に焼き、毎フレームは
// 可視矩形を半透明で1回転送する（機体が水の色をかぶる）。水面の線は区間ごとに
// sin で上下させる。当たり判定は波打たない（水面の行は固定）。
// しぶきが落ちた場所は波紋として一時的に振幅を足し、毎フレーム減衰する。

import { collectWaterfallRuns, spillArcRows } from './waterfallRuns.js';
import {
    TILE_SIZE, CANVAS_WIDTH, CANVAS_HEIGHT,
    WATER_FILL, WATER_BEHIND_FILL, WATER_SURFACE_COLOR, WATER_SURFACE_LINE_WIDTH, WATER_WAVE_AMPLITUDE, WATER_WAVE_LENGTH, WATER_WAVE_SPEED,
    WATER_RIPPLE_DECAY, WATER_RIPPLE_MIN,
    WATER_BUBBLE_COLOR, WATER_BUBBLE_RISE_MIN, WATER_BUBBLE_RISE_MAX, WATER_BUBBLE_EMIT_CHANCE,
    WATER_BUBBLE_LIFETIME, WATER_BUBBLE_MAX, WATER_BUBBLE_DRAG, WATER_BUBBLE_BUOYANCY, WATER_BUBBLE_SPAWNED_MAX,
    WATERFALL_MOUTH_TAPER, WATERFALL_MOUTH_WIDTH, RUNNING_WATER_THICKNESS, WATERFALL_SPILL_ARC_RADIUS,
    WATERFALL_SPLASH_INTERVAL, WATERFALL_SPLASH_FULL_DROP, WATERFALL_SPLASH_RIPPLE,
} from '../../utils/Constants.js';

const RIPPLE_WIDTH = 64; // px。波紋が効く横の範囲

// 2026年版 地底湖の深層ベース色（前景キャッシュ cache と面取り岩背後 behindCache で完全統一）。
// 液面から遠い深い場所ほど青みが薄くなり透明に近づく澄んだ表現を作るため、ベースは透明感の高い淡い青にする。
const WATER_DEEP_FILL = 'rgba(18, 96, 166, 0.20)';

// 2026年版 液面からの距離（px）に応じた表層〜中層の青みグラデーション（8px 刻み×10段＝80px）。
// 液面近くは澄んだアクアブルーで、液面から遠ざかるに従って青みが薄くなり WATER_DEEP_FILL へ溶け込む。
const WATER_GRADIENT_DEPTH = 80;
// 水面を覆う浮島やオーバーハングが画面端まで伸びていても途切れないよう、基準液面の伝播だけ左右に余白を取る。
const GRADIENT_LOOKUP_PAD_COLS = 24;
const WATER_SURFACE_BANDS = [
    { d0: 0,  d1: 8,  color: 'rgba(42, 198, 244, 0.29)' },
    { d0: 8,  d1: 16, color: 'rgba(38, 186, 236, 0.25)' },
    { d0: 16, d1: 24, color: 'rgba(34, 174, 228, 0.21)' },
    { d0: 24, d1: 32, color: 'rgba(30, 162, 220, 0.17)' },
    { d0: 32, d1: 40, color: 'rgba(26, 150, 210, 0.14)' },
    { d0: 40, d1: 48, color: 'rgba(24, 138, 200, 0.11)' },
    { d0: 48, d1: 56, color: 'rgba(22, 126, 190, 0.08)' },
    { d0: 56, d1: 64, color: 'rgba(20, 116, 182, 0.055)' },
    { d0: 64, d1: 72, color: 'rgba(19, 106, 174, 0.035)' },
    { d0: 72, d1: 80, color: 'rgba(18, 98, 166, 0.018)' },
];
// 水面直下の繊細な透光シマー帯（水面線の shadowBlur ガウシアンぼかしの代わりに軽量に輝きを補う）
const WATER_SURFACE_SHIMMER = { d0: 0.0, d1: 3.2, color: 'rgba(150, 246, 255, 0.28)' };
const WATER_GRADIENT_PASSES = [...WATER_SURFACE_BANDS, WATER_SURFACE_SHIMMER];

/** 水面の x での上下。基本の sin に、近くの波紋の分を足す。 */
export function surfaceOffset(x, t, ripples) {
    let y = Math.sin((x / WATER_WAVE_LENGTH) * Math.PI * 2 + t * WATER_WAVE_SPEED) * WATER_WAVE_AMPLITUDE;
    for (const rp of ripples) {
        const d = Math.abs(x - rp.x);
        if (d > RIPPLE_WIDTH) continue;
        // 波紋の中心（d=0）で最大、RIPPLE_WIDTH で 0 になる余弦の山。
        // sin(d/幅・π) だと中心がちょうど 0 になってしまい、
        // 波紋の真上で最も揺れる、という見た目にならない
        y += Math.cos((d / RIPPLE_WIDTH) * (Math.PI / 2)) * rp.strength * Math.cos(t * 0.4);
    }
    return y;
}

/** 水面の線を x0..x1 に描く。8px 刻みの折れ線。 */
export function drawSurfaceLine(ctx, x0, x1, surfaceY, t, ripples) {
    ctx.strokeStyle = WATER_SURFACE_COLOR;
    ctx.lineWidth = WATER_SURFACE_LINE_WIDTH;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 8) {
        const y = surfaceY + surfaceOffset(x, t, ripples);
        if (x === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
}

/**
 * 2つの整数から決まる疑似乱数（32bit）。泡の粒の出方を決める。Math.random は使わない
 * （tools/trace-water.mjs の画面の指紋が実行ごとに変わる）。game.rng は週ごとの決定性を壊すので論外
 */
function hash2(a, b) {
    let h = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 0x7f4a7c15, 0x85ebca77)) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d) >>> 0;
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39) >>> 0;
    return (h ^ (h >>> 15)) >>> 0;
}

/**
 * 岩ブロック (r, c) の背後に水を敷き始める Y。敷く必要が無ければ -1。
 *
 * 岩は面取り（bevel）で角が削られるので、水に面した角は背景が透けて**黒く抜ける**。
 * そこを埋めるために同じ色の水を岩の下に敷いている。
 *
 * 以前は「隣が満タンの水ブロックなら**タイル全体**に敷く」だった。これだと
 * 水際（液面のある行）や、水量が満たない浅い水の隣の岩には1ドットも敷かれず、
 * 湖のふちに沿って黒い三角の欠けが並ぶ（実測: 4面で面取りが水に面する岩 91個の
 * うち 33個が未処理のまま居座っていた。実機の指摘「黒く抜ける」）。
 *
 * 隣の水の**液面**を見て、そこから下だけ敷くようにする。水際の岩は液面から下だけが
 * 青くなり、液面より上の面取りは背景のまま＝水の外なので、これが正しい見え方になる。
 * 隣の塗りの上端は前景の塗りと同じ値（map.getWaterPaintTopY）を読む。以前は前景と背後で
 * 判定を別々に書いていて、背後の側に沈み判定が無く、面取りの角が 2px 黒く抜けた。
 * 滝の帯は細いので、滝のセルは -1（埋める根拠にしない）
 */
export function waterBackdropTopY(map, r, c) {
    let top = Infinity;
    for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const y = map.getWaterPaintTopY(r + dr, c + dc);
            if (y >= 0 && y < top) top = y;
        }
    }
    const bottom = (r + 1) * TILE_SIZE;
    if (top === Infinity || top >= bottom) return -1;   // 隣の水はこのタイルより下
    return Math.max(top, r * TILE_SIZE);
}

/**
 * 塗りのあるセルに8近傍で隣接する岩ブロックセルを収集する。
 * 実際に敷くかどうか（と、どの高さから敷くか）は waterBackdropTopY が決めるので、
 * ここは候補を漏れなく集めるだけ。
 */
export function collectBorderBlocks(map, cells) {
    const border = new Map();
    for (const [r, c] of cells) {
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;
                const nr = r + dr;
                const nc = c + dc;
                if (nr < 0 || nr >= map.rows || nc < 0 || nc >= map.cols) continue;
                if (map.isSolid(nr, nc) && waterBackdropTopY(map, nr, nc) >= 0) {
                    border.set(nr * map.cols + nc, [nr, nc]);
                }
            }
        }
    }
    return Array.from(border.values());
}

export function createWaterRenderer(env) {
    const game = env.game;
    const map = game.map;

    // 前景水用キャッシュ（水セルのみ。エンティティの上に重ねる）
    const cache = document.createElement('canvas');
    cache.width = map.width;
    cache.height = map.height;
    const cctx = cache.getContext('2d');

    // 下層水用キャッシュ（水セル＋境界ブロックセル。地形ブロックの下に敷く）
    const behindCache = document.createElement('canvas');
    behindCache.width = map.width;
    behindCache.height = map.height;
    const bctx = behindCache.getContext('2d');

    // 同じセルを何度も塗り直すので、塗る前に矩形をクリアしてから塗る。
    // そうしないと半透明の水が重ね塗りで濃くなってしまう。
    // 前景キャッシュ（cache）と岩の面取り背後キャッシュ（behindCache）は必ず均一な同色同濃度
    // （WATER_DEEP_FILL）で塗る。セル単位に「上の水マス数」で色を変えると、
    // 1) 水中に沈んだ陸地（岩）の真下が表層色にリセットされて縦縞・まだらになる
    // 2) 水位変動の差分再描画で下方のセルが古い深さ色のまま残りまだらになる
    // 3) 岩の面取り隙間（behindCache）と色が食い違って境界が浮く
    // ため、液面近くほど青く深部ほど透明に近づくグラデーションは drawOverWorld 側で毎フレーム水面基準に重ねる。
    const paint = (cells) => {
        cctx.fillStyle = WATER_DEEP_FILL;
        for (const [r, c] of cells) {
            cctx.clearRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
            const level = map.getWaterPaintTopY(r, c);
            if (level < 0) continue;
            const bottomY = (r + 1) * TILE_SIZE;
            const topY = Math.max(r * TILE_SIZE, Math.min(bottomY, level));
            if (bottomY - topY > 0) {
                cctx.fillRect(c * TILE_SIZE, topY, TILE_SIZE, bottomY - topY);
            }
        }
    };

    const paintBehind = (cells) => {
        bctx.fillStyle = WATER_DEEP_FILL;
        for (const [r, c] of cells) {
            bctx.clearRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
            // 隣の水の液面から下だけ敷く（水際の岩で液面より上まで青くしない）
            const topY = waterBackdropTopY(map, r, c);
            if (topY < 0) continue;
            bctx.fillRect(c * TILE_SIZE, topY, TILE_SIZE, (r + 1) * TILE_SIZE - topY);
        }
    };

    // 生成直後の作り直しで溜まった分は、この直後に全部塗るので捨てる
    map.takeWaterRepaintCells();
    const initialCells = [];
    for (let r = 0; r < map.rows; r++) {
        for (let c = 0; c < map.cols; c++) {
            if (map.getWaterPaintTopY(r, c) >= 0) initialCells.push([r, c]);
        }
    }
    paint(initialCells);
    paintBehind(collectBorderBlocks(map, initialCells));

    // 塗り直す: 前景の水と、そのまわりの岩の背後の水
    const repaint = (repaintList) => {
        paint(repaintList);

        // 下層水キャッシュ（behindCache）の更新:
        // 1. repaintList 自体（水・空間セル）をクリア
        for (const [r, c] of repaintList) {
            bctx.clearRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }

        // 2. repaintList の周囲8マスにある岩ブロック（境界候補）を収集
        const borderCandidateKeys = new Set();
        for (const [r, c] of repaintList) {
            for (let dr = -1; dr <= 1; dr++) {
                for (let dc = -1; dc <= 1; dc++) {
                    if (dr === 0 && dc === 0) continue;
                    const nr = r + dr;
                    const nc = c + dc;
                    if (nr < 0 || nr >= map.rows || nc < 0 || nc >= map.cols) continue;
                    if (map.isSolid(nr, nc)) borderCandidateKeys.add(nr * map.cols + nc);
                }
            }
        }

        // 3. 影響範囲の岩ブロックを塗り直す。paintBehind が自分でクリアしてから
        //    液面より下だけを敷くので、ここは候補をそのまま渡せばよい
        //    （敷く必要が無いものは waterBackdropTopY が -1 を返してクリアだけで終わる）
        const borderToRepaint = [];
        for (const key of borderCandidateKeys) {
            borderToRepaint.push([Math.floor(key / map.cols), key % map.cols]);
        }
        paintBehind(borderToRepaint);
    };

    // 塗りの上端が変わったセルを map から引き取って塗り直す。塗り直しの経路はこれ1本だけ。
    // 以前は水量が変わったセルの上下と同じ行の水面を塗り直す invalidate があり、どのセルの
    // 見た目が変わるかを描画側で推測していた。液面の平均が遠くまで動く形などを取りこぼし、
    // 古い塗りの不具合が3回出たので、変わったかどうかは焼いた値の前後で map 側が決める
    // （rebuildWaterCache の paintTopY の説明）
    let waterVersion = 1;
    const syncWithMap = () => {
        const cells = map.takeWaterRepaintCells();
        if (cells.length > 0) {
            repaint(cells);
            waterVersion++;
        }
    };

    // 泡のマスの真下の水面には線を引かず、グラデーションの起点にもしない。泡は水として塗っているので、
    // その下の水面は流れ落ちる水の途中で、線を引くと泡の柱の途中に横線が入る（種別は水面のまま）
    const lineAt = (r, c) => map.isWaterSurface(r, c) && !map.isWaterFoam(r - 1, c);

    // 表層グラデーション用の基準液面グリッド（毎フレームのアロケーションを避けるため使い回す）。
    // 水面セグメントの真下だけ塗ると、水面の高さに岩（浮島・オーバーハング）がある列でグラデーションが
    // すっぽり抜けて垂直の縦縞になる。水面セルの avgY を水セルの繋がり（4近傍）に沿って横・下へ
    // 伝播させて各セルに唯一の基準液面を割り当てることで、浮島・沈んだ岩・オーバーハングのすべてで
    // 二重塗りなく水平一直線に揃い、岩壁や乾いた空洞で隔てた別池には漏れない。
    // drawBehindTerrain と drawOverWorld は同一フレーム・同一カメラで連続して呼ばれるため、
    // (camX, camY, waterVersion) が一致していれば直前の結果をそのまま再利用して BFS 回数を半減する。
    let refGrid = new Int16Array(0);
    let bfsQueue = new Int32Array(0);
    let segVisited = new Uint8Array(0);
    let cachedGrid = null;
    let cachedCamX = NaN;
    let cachedCamY = NaN;
    let cachedVersion = -1;

    const buildSurfaceRefGrid = (camX, camY) => {
        if (cachedGrid && cachedCamX === camX && cachedCamY === camY && cachedVersion === waterVersion) {
            return cachedGrid;
        }
        const startCol = Math.max(0, Math.floor(camX / TILE_SIZE) - 1);
        const endCol = Math.min(map.cols - 1, Math.ceil((camX + CANVAS_WIDTH) / TILE_SIZE) + 1);
        const startRow = Math.max(0, Math.floor((camY - 16) / TILE_SIZE));
        const endRow = Math.min(map.rows - 1, Math.ceil((camY + CANVAS_HEIGHT + 16) / TILE_SIZE));

        const gradStartCol = Math.max(0, startCol - GRADIENT_LOOKUP_PAD_COLS);
        const gradEndCol = Math.min(map.cols - 1, endCol + GRADIENT_LOOKUP_PAD_COLS);
        const gradStartRow = Math.max(0, Math.floor((camY - WATER_GRADIENT_DEPTH - 16) / TILE_SIZE));
        const gradEndRow = Math.min(map.rows - 1, endRow + Math.ceil(WATER_GRADIENT_DEPTH / TILE_SIZE));

        const gridCols = gradEndCol - gradStartCol + 1;
        const gridRows = gradEndRow - gradStartRow + 1;
        const n = gridCols * gridRows;
        if (refGrid.length < n) {
            refGrid = new Int16Array(n);
            bfsQueue = new Int32Array(n);
        }
        refGrid.fill(-1, 0, n);

        let head = 0;
        let tail = 0;
        for (let r = gradStartRow; r <= gradEndRow; r++) {
            const rowOff = (r - gradStartRow) * gridCols;
            for (let c = gradStartCol; c <= gradEndCol; c++) {
                if (!lineAt(r, c)) continue;
                const avgY = map.getSurfaceY(r, c);
                if (avgY < 0 || r * TILE_SIZE >= avgY + WATER_GRADIENT_DEPTH) continue;
                const idx = rowOff + (c - gradStartCol);
                refGrid[idx] = avgY;
                bfsQueue[tail++] = idx;
            }
        }

        // 水セルどうしの4近傍で基準液面を伝播する。グラデーションが届く深さ（WATER_GRADIENT_DEPTH）を
        // 超えた行には広げないため、深い湖底まで無駄に走査せず、水面下の別室（岩で密閉）にも漏れない。
        while (head < tail) {
            const idx = bfsQueue[head++];
            const avgY = refGrid[idx];
            const lr = (idx / gridCols) | 0;
            const lc = idx - lr * gridCols;
            const r = gradStartRow + lr;
            const c = gradStartCol + lc;

            const tryPush = (nlr, nlc, nr, nc) => {
                const nIdx = nlr * gridCols + nlc;
                if (refGrid[nIdx] >= 0) return;
                if (nr * TILE_SIZE >= avgY + WATER_GRADIENT_DEPTH || (nr + 1) * TILE_SIZE <= avgY) return;
                if (map.getWaterPaintTopY(nr, nc) < 0) return;
                refGrid[nIdx] = avgY;
                bfsQueue[tail++] = nIdx;
            };

            if (lc > 0) tryPush(lr, lc - 1, r, c - 1);
            if (lc + 1 < gridCols) tryPush(lr, lc + 1, r, c + 1);
            if (lr + 1 < gridRows) tryPush(lr + 1, lc, r + 1, c);
            if (lr > 0) tryPush(lr - 1, lc, r - 1, c);
        }

        cachedCamX = camX;
        cachedCamY = camY;
        cachedVersion = waterVersion;
        cachedGrid = {
            startCol, endCol, startRow, endRow,
            gradStartCol, gradStartRow, gridCols, gridRows,
            hasAny: tail > 0,
        };
        return cachedGrid;
    };

    const renderer = {
        t: 0,
        ripples: [],
        bubbles: [],
        spawnedBubbles: 0,   // bubbles のうち addBubble で撒かれた粒の数（泡のマスの粒と上限を分けて数える）
        // 前のフレームに描いた床を流れる水の帯（_drawWaterfalls が組み立てる）。ホバーの水滴の
        // 判定（waterClearance）が読む。床を流れる水はセルとしては空なので、描いた帯そのものを
        // 答えにしないと「見えている水の上なのに水滴が出ない」になる（2026-10-11 実機の指摘）
        runningSheets: [],
        // 前のフレームに描いた滝の着水点 { x, y, strength }（_drawWaterfalls が組み立てる）。
        // update が WATERFALL_SPLASH_INTERVAL おきにここからしぶきと水煙を上げる。粒を出すのは
        // 更新の側（描画のフレームレートで数が変わらないように）、場所は描いた滝そのもの
        splashSources: [],
        /**
         * (x, y) に床を流れる水の帯が描かれているか。読むのは前のフレームに描いた帯で、
         * 画面の外は組み立てていないので答えない（画面外の水滴は見えないので構わない）
         */
        isRunningWaterAt(x, y) {
            for (const sheet of this.runningSheets) {
                if (y < sheet.y || y >= sheet.y + RUNNING_WATER_THICKNESS) continue;
                for (const [a, b] of sheet.segments) if (x >= a && x < b) return true;
            }
            return false;
        },
        update() {
            this.t++;
            if (game.spawnWaterfallSplash && this.t % WATERFALL_SPLASH_INTERVAL === 0) {
                for (const s of this.splashSources) game.spawnWaterfallSplash(s.x, s.y, s.strength);
            }
            for (const rp of this.ripples) rp.strength *= WATER_RIPPLE_DECAY;
            this.ripples = this.ripples.filter((rp) => rp.strength >= WATER_RIPPLE_MIN);
            this._updateBubbles();

            // 滝の着水波紋（12フレームごとに小さな波紋を励起）。
            // 着水点＝滝のセルの真下が滝でない水。以前は水源の列を下へ辿って最初の
            // 水で起こしていたが、水は棚を伝って横へずれながら落ちるので、着水して
            // いない列で波が立っていた
            if (this.t % 12 === 0) {
                for (const c of map.waterfallLandingCols()) this.addRipple((c + 0.5) * TILE_SIZE, WATERFALL_SPLASH_RIPPLE);
            }
        },
        /**
         * 泡の粒: 泡のマスから生まれ、水の中を昇り、水の外へ出るか寿命で消える。泡のマスは1か所に
         * 3フレームも続かない（362回のうち343回）ので、マスが消えても粒は昇り続ける。生む場所は
         * map の泡のマスの一覧（同時に多くて7つ）だけを見る。
         * addBubble で撒かれた粒（噴射・水中の爆発）も同じ配列で昇る。泡のマスの粒は横の初速が 0 で
         * 昇る速さ up が最初から rise なので、抵抗と浮力の式を通っても値は変わらない
         */
        _updateBubbles() {
            const cols = map.cols;
            const foamBubbles = this.bubbles.length - this.spawnedBubbles;
            let emitted = 0;
            for (const k of map.getWaterFoamCells()) {
                if (foamBubbles + emitted >= WATER_BUBBLE_MAX) break;
                const h = hash2(this.t, k);
                if ((h % 1000) / 1000 >= WATER_BUBBLE_EMIT_CHANCE) continue;
                const g = hash2(h, k);
                const r = Math.floor(k / cols), c = k % cols;
                const x = c * TILE_SIZE + 2 + (g % (TILE_SIZE - 4));
                const rise = WATER_BUBBLE_RISE_MIN + ((g >>> 12) % 1000) / 1000 * (WATER_BUBBLE_RISE_MAX - WATER_BUBBLE_RISE_MIN);
                this.bubbles.push({
                    x, x0: x,
                    y: (r + 1) * TILE_SIZE - 2 - ((g >>> 8) % 4),
                    vx: 0, up: rise, rise,
                    size: (g >>> 22) & 1 ? 2 : 1,
                    phase: ((g >>> 23) % 628) / 100,
                    age: 0, life: WATER_BUBBLE_LIFETIME,
                });
                emitted++;
            }
            // 水の中にいるか: 水（液面より下）か、泡のマス（種別は空気なので isWaterAtPixel では拾えない）
            const inWater = (b) => map.isWaterAtPixel(b.x, b.y)
                || map.isWaterFoam(Math.floor(b.y / TILE_SIZE), Math.floor(b.x / TILE_SIZE));
            let spawned = 0;
            this.bubbles = this.bubbles.filter((b) => {
                b.age++;
                b.vx *= WATER_BUBBLE_DRAG;
                b.up += (b.rise - b.up) * WATER_BUBBLE_BUOYANCY;
                b.x0 += b.vx;
                b.y -= b.up;
                b.x = b.x0 + Math.sin(b.age * 0.25 + b.phase) * 0.6;   // 昇りながら左右に少し揺れる
                const alive = b.age < b.life && inWater(b);
                if (alive && b.spawned) spawned++;
                return alive;
            });
            this.spawnedBubbles = spawned;
        },
        /**
         * 泡の粒を外から1つ足す（噴射・水中の爆発。SpawnEffects.spawnBubbles が呼ぶ）。
         * 水の中かどうかは呼ぶ側が見る。水の外に置いても次の更新で消えるだけ。
         * @param {{x:number, y:number, vx:number, up:number, rise:number, size:number, life:number}} b
         *   vx 横の初速（右が +）、up 縦の初速（上が +。噴流に押されて下へ向かうなら負）、
         *   rise 浮力で落ち着く昇る速さ
         */
        addBubble({ x, y, vx, up, rise, size, life }) {
            if (this.spawnedBubbles >= WATER_BUBBLE_SPAWNED_MAX) return;
            this.bubbles.push({
                x, x0: x, y, vx, up, rise, size,
                phase: Math.random() * Math.PI * 2,
                age: 0, life, spawned: true,
            });
            this.spawnedBubbles++;
        },
        addRipple(x, strength) {
            this.ripples.push({ x, strength });
        },
        onBlockDestroyed(r, c) {
            // ブロックが破壊されて空間になったので、下層水および前景水キャッシュを必ず消去する
            bctx.clearRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
            cctx.clearRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
            waterVersion++;
        },
        drawBehindTerrain(ctx, camX, camY) {
            syncWithMap();
            const sx = Math.max(0, Math.floor(camX));
            const sy = Math.max(0, Math.floor(camY));
            const sw = Math.min(CANVAS_WIDTH, map.width - sx);
            const sh = Math.min(CANVAS_HEIGHT, map.height - sy);
            if (sw > 0 && sh > 0) ctx.drawImage(behindCache, sx, sy, sw, sh, sx, sy, sw, sh);

            // 水際の岩は面取り（bevel）の角から背後の水が覗く。behindCache 単色だけだと表層グラデーション
            // との境目で角の隙間が少し暗く浮くため、岩の背後にも同じ深さ帯を液面から下だけ敷いておく
            // （直後の map.draw が岩の本体を不透明に上書きするので、面取りの隙間だけに効く）。
            const grid = buildSurfaceRefGrid(camX, camY);
            if (!grid.hasAny) return;
            const { startCol, endCol, startRow, endRow, gradStartCol, gradStartRow, gridCols, gridRows } = grid;
            const viewTop = camY;
            const viewBottom = camY + CANVAS_HEIGHT;
            const borderRocks = [];
            for (let r = startRow; r <= endRow; r++) {
                const lr = r - gradStartRow;
                for (let c = startCol; c <= endCol; c++) {
                    if (!map.isSolid(r, c)) continue;
                    const backdropTop = waterBackdropTopY(map, r, c);
                    if (backdropTop < 0) continue;
                    // 8近傍の水セルが持つ基準液面のうち最も高い（値が小さい）ものを拾う
                    let bestY = Infinity;
                    const lc = c - gradStartCol;
                    for (let dr = -1; dr <= 1; dr++) {
                        const nlr = lr + dr;
                        if (nlr < 0 || nlr >= gridRows) continue;
                        const rowOff = nlr * gridCols;
                        for (let dc = -1; dc <= 1; dc++) {
                            if (dr === 0 && dc === 0) continue;
                            const nlc = lc + dc;
                            if (nlc < 0 || nlc >= gridCols) continue;
                            const y = refGrid[rowOff + nlc];
                            if (y >= 0 && y < bestY) bestY = y;
                        }
                    }
                    if (bestY < Infinity && backdropTop < bestY + WATER_GRADIENT_DEPTH) {
                        borderRocks.push({ r, c, top: backdropTop, avgY: bestY });
                    }
                }
            }
            if (borderRocks.length === 0) return;

            for (const band of WATER_GRADIENT_PASSES) {
                ctx.fillStyle = band.color;
                for (const rk of borderRocks) {
                    const yTop = rk.avgY + band.d0;
                    const yBot = rk.avgY + band.d1;
                    const ry0 = Math.max(yTop, rk.top);
                    const ry1 = Math.min(yBot, (rk.r + 1) * TILE_SIZE);
                    if (ry1 <= ry0 || ry1 <= viewTop || ry0 >= viewBottom) continue;
                    ctx.fillRect(rk.c * TILE_SIZE, ry0, TILE_SIZE, ry1 - ry0);
                }
            }
        },
        drawOverWorld(ctx, camX, camY) {
            syncWithMap();
            const sx = Math.max(0, Math.floor(camX));
            const sy = Math.max(0, Math.floor(camY));
            const sw = Math.min(CANVAS_WIDTH, map.width - sx);
            const sh = Math.min(CANVAS_HEIGHT, map.height - sy);
            if (sw > 0 && sh > 0) ctx.drawImage(cache, sx, sy, sw, sh, sx, sy, sw, sh);

            // 基準液面グリッドを組み立てる。水面が画面上端のすぐ外へスクロールアウトしても、
            // また水面を覆う岩（浮島・オーバーハング）が画面端まで伸びていても途切れないよう
            // 上方向と左右に余白を取って水セル伝いに伝播する。
            const grid = buildSurfaceRefGrid(camX, camY);
            const { startCol, endCol, startRow, endRow, gradStartCol, gradStartRow, gridCols } = grid;

            // 画面内の水面セグメントを集める（水面の波線とコースティクスは空気に面した水面のみ）。
            const segments = [];
            const visCols = endCol - startCol + 1;
            const visRows = endRow - startRow + 1;
            const visN = visCols * visRows;
            if (segVisited.length < visN) segVisited = new Uint8Array(visN);
            segVisited.fill(0, 0, visN);
            for (let r = startRow; r <= endRow; r++) {
                const vRowOff = (r - startRow) * visCols;
                for (let c = startCol; c <= endCol; c++) {
                    if (segVisited[vRowOff + (c - startCol)]) continue;
                    if (!lineAt(r, c)) continue;
                    let c0 = c;
                    while (c0 - 1 >= 0 && lineAt(r, c0 - 1)) c0--;
                    let c1 = c;
                    while (c1 + 1 < map.cols && lineAt(r, c1 + 1)) c1++;
                    const m0 = Math.max(startCol, c0);
                    const m1 = Math.min(endCol, c1);
                    for (let cc = m0; cc <= m1; cc++) segVisited[vRowOff + (cc - startCol)] = 1;
                    segments.push({ r, c0, c1 });
                }
            }

            // 各セグメントを平均水位で水平に描く。
            // 画面横断の折れ線への shadowBlur はガウシアンぼかしの負荷が大きいため使わず、
            // 1本のシャープな波線＋直下の透光シマー帯（WATER_SURFACE_SHIMMER）で軽く光彩を表現する。
            ctx.strokeStyle = WATER_SURFACE_COLOR;
            ctx.lineWidth = WATER_SURFACE_LINE_WIDTH;
            ctx.beginPath();
            for (const seg of segments) {
                const avgY = map.getSurfaceY(seg.r, seg.c0);
                const x0 = seg.c0 * TILE_SIZE;
                const x1 = (seg.c1 + 1) * TILE_SIZE;
                for (let x = x0; x <= x1; x += 8) {
                    const y = avgY + surfaceOffset(x, this.t, this.ripples);
                    if (x === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                }
            }
            ctx.stroke();

            // 2026年版 液面基準の滑らかな透明感グラデーション（fillRect のみで描画契約厳守）。
            // 画面内に現れる基準液面 avgY ごと・バンドごとに、同じ基準液面を持つ水セルを水平連続ランで
            // 1回だけ塗る。浮島（水面を覆う岩）や沈んだ岩を挟んでも同じ水深が水平一直線に揃う。
            if (grid.hasAny) {
                const viewTop = camY;
                const viewBottom = camY + CANVAS_HEIGHT;
                const uniqueAvgYs = [];
                for (let r = startRow; r <= endRow; r++) {
                    const rowOff = (r - gradStartRow) * gridCols;
                    for (let c = startCol; c <= endCol; c++) {
                        const y = refGrid[rowOff + (c - gradStartCol)];
                        if (y >= 0 && !uniqueAvgYs.includes(y)) uniqueAvgYs.push(y);
                    }
                }

                for (const band of WATER_GRADIENT_PASSES) {
                    ctx.fillStyle = band.color;
                    for (const avgY of uniqueAvgYs) {
                        const yTop = avgY + band.d0;
                        const yBot = avgY + band.d1;
                        if (yBot <= yTop || yBot <= viewTop || yTop >= viewBottom) continue;
                        const r0 = Math.max(startRow, Math.floor(yTop / TILE_SIZE));
                        const r1 = Math.min(endRow, Math.floor((yBot - 0.001) / TILE_SIZE));
                        for (let r = r0; r <= r1; r++) {
                            const ry0 = Math.max(yTop, r * TILE_SIZE);
                            const ry1 = Math.min(yBot, (r + 1) * TILE_SIZE);
                            if (ry1 <= ry0 || ry1 <= viewTop || ry0 >= viewBottom) continue;
                            const rowOff = (r - gradStartRow) * gridCols;
                            let runStart = -1;
                            let runTop = 0;
                            for (let c = startCol; c <= endCol + 1; c++) {
                                let top = -1;
                                if (c <= endCol && refGrid[rowOff + (c - gradStartCol)] === avgY) {
                                    const paintTop = map.getWaterPaintTopY(r, c);
                                    if (paintTop >= 0) {
                                        const t = Math.max(ry0, paintTop);
                                        if (t < ry1) top = t;
                                    }
                                }
                                if (top >= 0) {
                                    if (runStart < 0) {
                                        runStart = c;
                                        runTop = top;
                                    } else if (top !== runTop) {
                                        ctx.fillRect(runStart * TILE_SIZE, runTop, (c - runStart) * TILE_SIZE, ry1 - runTop);
                                        runStart = c;
                                        runTop = top;
                                    }
                                } else if (runStart >= 0) {
                                    ctx.fillRect(runStart * TILE_SIZE, runTop, (c - runStart) * TILE_SIZE, ry1 - runTop);
                                    runStart = -1;
                                }
                            }
                        }
                    }
                }
            }

            // コースティクス（開いた水面の直下のみ揺らぐ光網）
            for (const seg of segments) {
                const avgY = map.getSurfaceY(seg.r, seg.c0);
                const x0 = seg.c0 * TILE_SIZE;
                const x1 = (seg.c1 + 1) * TILE_SIZE;

                // 1) 表層コースティクス（波と同期して揺らぐシアン光網・水セル内のみ）
                ctx.fillStyle = 'rgba(180, 250, 255, 0.28)';
                const phase1 = (this.t * 0.62) % 24;
                for (let x = x0 + phase1; x < x1 - 6; x += 24) {
                    const y = avgY + 5 + Math.sin(x * 0.11 + this.t * 0.08) * 2.2;
                    const row = Math.floor(y / TILE_SIZE);
                    const col = Math.floor((x + 4) / TILE_SIZE);
                    if (map.getWaterPaintTopY(row, col) < 0) continue;
                    const w = 7 + 4.5 * Math.sin(x * 0.09 + this.t * 0.07);
                    ctx.fillRect(x, y, Math.min(w, x1 - x), 1.6);
                }

                // 2) 中層コースティクス（逆位相でゆっくり漂う深い光の揺らめき・水セル内のみ）
                ctx.fillStyle = 'rgba(90, 225, 255, 0.16)';
                const phase2 = ((28 - (this.t * 0.38) % 28)) % 28;
                for (let x = x0 + phase2; x < x1 - 8; x += 28) {
                    const y = avgY + 15 + Math.cos(x * 0.08 - this.t * 0.06) * 3.0;
                    const row = Math.floor(y / TILE_SIZE);
                    const col = Math.floor((x + 4) / TILE_SIZE);
                    if (map.getWaterPaintTopY(seg.r + 1, col) < 0 || map.getWaterPaintTopY(row, col) < 0) continue;
                    const w = 10 + 5 * Math.cos(x * 0.07 - this.t * 0.05);
                    ctx.fillRect(x, y, Math.min(w, x1 - x), 1.5);
                }
            }

            this._drawWaterfalls(ctx, startCol, endCol, startRow, endRow);
            this._drawBubbles(ctx, camX, camY);
        },
        /** 泡の粒を描く（2026年版: 芯の fillRect 契約を保ちつつ透光ガラス気泡＋鏡面反射点） */
        _drawBubbles(ctx, camX, camY) {
            if (this.bubbles.length === 0) return;
            const canArc = typeof ctx.arc === 'function';
            for (const b of this.bubbles) {
                if (b.x < camX - 4 || b.x > camX + CANVAS_WIDTH + 4 || b.y < camY - 4 || b.y > camY + CANVAS_HEIGHT + 4) continue;
                const fade = Math.min(1, (b.life - b.age) / 8);
                if (fade < 1) ctx.globalAlpha = fade;
                if (canArc) {
                    const r = Math.max(1.5, b.size * 1.05);
                    ctx.fillStyle = 'rgba(155, 240, 255, 0.30)';
                    ctx.beginPath();
                    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
                    ctx.beginPath();
                    ctx.arc(b.x - r * 0.35, b.y - r * 0.35, Math.max(0.45, r * 0.32), 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.fillStyle = WATER_BUBBLE_COLOR;
                ctx.fillRect(Math.round(b.x - b.size / 2), Math.round(b.y - b.size / 2), b.size, b.size);
                if (fade < 1) ctx.globalAlpha = 1;
            }
        },
        /**
         * 滝と床を流れる水を描く。帯・床の水は前景の水と同じ色と濃さ（WATER_FILL）で、
         * 筋としぶきは明るい色で上に重ねる。
         */
        _drawWaterfalls(ctx, startCol, endCol, startRow, endRow) {
            const runs = collectWaterfallRuns(map, startCol, endCol, startRow, endRow);
            const t = this.t;
            this.runningSheets = [];
            this.splashSources = [];
            for (const run of runs) {
                if (run.sheet) this.runningSheets.push(run.sheet);
                if (run.feedSheet) this.runningSheets.push(run.feedSheet);
                // 着水点（水面でも床でも）。強さは落差に比例し、WATERFALL_SPLASH_FULL_DROP で頭打ち
                if (run.landing !== 'none') {
                    this.splashSources.push({
                        x: run.x + run.width / 2,
                        y: run.bottomY,
                        strength: Math.min(1, Math.max(0, (run.bottomY - run.topY) / WATERFALL_SPLASH_FULL_DROP)),
                    });
                }
            }

            ctx.fillStyle = WATER_FILL;
            for (const run of runs) {
                let top = run.topY;
                // 岩の口から出る水は、口の真下で細く、WATERFALL_MOUTH_TAPER をかけて
                // 帯の幅まで広がる。以前は口の下を1タイル空けて滴りの点を描いていた
                if (run.source === 'mouth') {
                    const cx = run.x + run.width / 2;
                    const taper = Math.min(WATERFALL_MOUTH_TAPER, run.bottomY - top);
                    for (let i = 0; i < taper; i++) {
                        const w = WATERFALL_MOUTH_WIDTH + (run.width - WATERFALL_MOUTH_WIDTH) * (i + 1) / taper;
                        ctx.fillRect(cx - w / 2, top + i, w, 1);
                    }
                    top += taper;
                }
                // 床の縁から落ちる水は、進む側の角を四分円で丸める。床の水の上面と同じ高さで
                // 始まるので、水が縁を回り込んで落ち始める形になる
                if (run.source === 'spill') {
                    const arc = spillArcRows(run.align, run.x, run.width, WATERFALL_SPILL_ARC_RADIUS);
                    for (let i = 0; i < arc.length && top + i < run.bottomY; i++) {
                        ctx.fillRect(arc[i][0], top + i, arc[i][1] - arc[i][0], 1);
                    }
                    top += Math.min(arc.length, Math.max(0, run.bottomY - top));
                }
                if (run.bottomY > top) ctx.fillRect(run.x, top, run.width, run.bottomY - top);
                for (const sheet of [run.sheet, run.feedSheet]) {
                    if (!sheet) continue;
                    for (const [a, b] of sheet.segments) ctx.fillRect(a, sheet.y, b - a, RUNNING_WATER_THICKNESS);
                }
            }

            ctx.fillStyle = 'rgba(220, 245, 255, 0.65)';
            const streakLen = 6;
            for (const run of runs) {
                // 流下する短い筋。タイルごとに2本、区間の中だけ
                for (let r = Math.max(run.headR, startRow); r <= Math.min(run.footR + 1, endRow); r++) {
                    for (let k = 0; k < 2; k++) {
                        const py = r * TILE_SIZE + ((t + k * 8 + run.c * 5 + r * 3) % TILE_SIZE);
                        if (py < run.topY || py + streakLen > run.bottomY) continue;
                        // 丸めた角の外（水の無いところ）に筋が浮かないよう、丸めた範囲では描かない
                        if (run.source === 'spill' && py < run.topY + WATERFALL_SPILL_ARC_RADIUS) continue;
                        ctx.fillRect(run.x + 1.5 + k * (run.width - 4), py, 1.5, streakLen);
                    }
                }
                // 床を流れる水の筋。流れる向きに動く
                // 筋は帯を敷いたところ（segments）の中だけ。全長に描くと、水たまりや湖の
                // 上を横切る区間で水面に破線が乗って見えた
                for (const sheet of [run.sheet, run.feedSheet]) {
                    if (!sheet) continue;
                    const len = sheet.x1 - sheet.x0;
                    for (let s = 0; s < len; s += 10) {
                        const off = ((s + t * 1.5 * sheet.dir) % len + len) % len;
                        const a = sheet.x0 + off;
                        const seg = sheet.segments.find(([x0, x1]) => a >= x0 && a < x1);
                        if (!seg) continue;
                        const w = Math.min(4, seg[1] - a);
                        if (w > 0) ctx.fillRect(a, sheet.y + 1, w, 1);
                    }
                }
                // 2026年版 滝の両縁透光シマー＆高速中央白泡ストリーク
                if (run.bottomY > run.topY + 4) {
                    const edgeTop = run.source === 'spill' ? run.topY + WATERFALL_SPILL_ARC_RADIUS : run.topY;
                    if (run.bottomY > edgeTop) {
                        ctx.fillStyle = 'rgba(170, 245, 255, 0.30)';
                        ctx.fillRect(run.x, edgeTop, 1, run.bottomY - edgeTop);
                        ctx.fillRect(run.x + run.width - 1, edgeTop, 1, run.bottomY - edgeTop);
                        // 中央の高速落下フォーム筋
                        ctx.fillStyle = 'rgba(240, 252, 255, 0.78)';
                        const fastOff = (t * 2 + run.c * 7) % 14;
                        for (let fy = edgeTop + fastOff; fy + 5 < run.bottomY; fy += 14) {
                            ctx.fillRect(run.x + run.width * 0.5 - 0.6, fy, 1.2, 5);
                        }
                    }
                    ctx.fillStyle = 'rgba(220, 245, 255, 0.65)';
                }

                // 着水のしぶき（2026年版: 多層白霧ハロー＋泡立つ帯＋跳ねる飛沫）
                if (run.landing !== 'none') {
                    const by = Math.round(run.bottomY);
                    ctx.fillStyle = 'rgba(165, 242, 255, 0.22)';
                    ctx.fillRect(run.x - 7, by - 5, run.width + 14, 5);
                    ctx.fillStyle = 'rgba(220, 245, 255, 0.38)';
                    ctx.fillRect(run.x - 4, by - 1, run.width + 8, 1.5);
                    ctx.fillStyle = 'rgba(245, 253, 255, 0.72)';
                    ctx.fillRect(run.x - 2, by - 3, run.width + 4, 2);
                    ctx.fillStyle = 'rgba(220, 245, 255, 0.75)';
                    const splashY = by - 4;
                    for (let s = 0; s < 5; s++) {
                        const sx = run.x - 4 + ((t * 2 + s * 5 + run.c * 3) % (run.width + 8));
                        const sy = splashY - Math.abs(Math.sin(t * 0.35 + s * 2 + run.c) * 6);
                        ctx.fillRect(sx, sy, 1.5, 1.5);
                    }
                }
            }
            // 岩の口の縁の明るい線（水が岩から出てくるところ）
            ctx.fillStyle = WATER_SURFACE_COLOR;
            for (const run of runs) {
                if (run.source !== 'mouth') continue;
                ctx.fillRect(run.x + run.width / 2 - 2, run.topY, 4, 1);
            }
        },
        drawOverlay() { },
        drawDemoOverlay() { },
    };
    return renderer;
}

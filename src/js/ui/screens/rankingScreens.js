// ============================================
// Ranking Screens
// ============================================
//
// 週間ランキング（ローカル／グローバル）・Wall of Fame・面別ランキングの描画。
// 4画面とも同じ表を描くので、_drawRankingList が枠と行を引き受け、
// 各画面は見出しと色と行データだけを渡す。
//
// 列の座標は screens/layout.js に置いてある（RANKING_COLUMNS / FAME_COLUMNS）。
// 実機で見て決めた値なので、動かすときはあちらのコメントを読むこと。
//
// **ScreenRenderer.prototype へ Object.assign で混ぜる前提**のオブジェクト
// リテラルで、`this` は ScreenRenderer を指す（理由は screens/miniMap.js の冒頭）。

import { flagEmoji } from '../../utils/geo.js';
import { formatClock } from '../../utils/formatTime.js';
import { lerpColor } from '../../utils/color.js';
import { drawStageScene, stageTitle } from '../StageScene.js';
import {
    UI, TIER, ROW_HIGHLIGHT, SPACE, lineHeight, headingFont, tabularFont,
    drawFrame, drawTacticalBg, drawHeaderWings, drawCornerBrackets, hexToRgbString,
} from '../theme.js';
import {
    RANKING_COLUMNS, RANKING_TABLE_WIDTH, RANKING_SLOTS,
    FAME_COLUMNS, FAME_BLOCK_WIDTH,
    STAGE_SCREEN,
} from './layout.js';

export const RankingScreens = {
    _drawRankingList(ctx, o) {
        const canvas = this.game.canvas;
        const W = canvas.width;
        const H = canvas.height;
        const cx = W / 2;
        const t = Date.now() * 0.001;
        const cols = RANKING_COLUMNS;
        const tableW = RANKING_TABLE_WIDTH;
        const left = Math.round((W - tableW) / 2);
        const accentRgb = hexToRgbString(o.titleColor);

        // タイトル・操作説明と共通の 2026 年版ディープスペース＋透視ホログリッド背景（走査線1パス含む）
        drawTacticalBg(ctx, W, H, accentRgb, t);

        // 左右ウイングライン＋Orbitron メタリック見出し
        drawHeaderWings(ctx, cx, 32, Math.min(340, W * 0.34), Math.min(540, W * 0.46), accentRgb);
        ctx.textAlign = 'center';
        ctx.font = headingFont('title', true);
        this._metallicText(ctx, o.title, cx, 40, o.titleColor);

        // 副題は表題の説明。小さくして表題との差をはっきりさせる。
        ctx.fillStyle = o.subtitleColor;
        ctx.font = headingFont('small');
        ctx.fillText(o.subtitle, cx, 40 + SPACE.md + 2);

        // --- 見出し行とグラスパネル枠 ---
        const headerY = 40 + SPACE.md + SPACE.lg + 2;
        const scores = o.scores || [];
        const slots = RANKING_SLOTS;
        const startY = headerY + SPACE.lg + SPACE.xs;
        const bottom = H - SPACE.xl;
        const lineH = Math.floor((bottom - startY) / slots);

        // 表全体を 2026 年版タクティカル・グラスパネルに収める
        const panelPadX = 28;
        const panelX = left - panelPadX;
        const panelW = tableW + panelPadX * 2;
        const panelY = headerY - 18;
        const panelH = (startY + (slots - 1) * lineH + 16) - panelY;
        drawFrame(ctx, panelX, panelY, panelW, panelH, `rgba(${accentRgb}, 0.55)`, {
            fill: UI.panelFill, radius: 10, lineWidth: 1.25,
        });
        drawCornerBrackets(ctx, panelX + 2, panelY + 2, panelW - 4, panelH - 4, o.titleColor, 12);

        // 列見出し帯（グラデーションヘッダ）
        const headBandH = 26;
        if (typeof ctx.createLinearGradient === 'function') {
            const hg = ctx.createLinearGradient(panelX + 6, 0, panelX + panelW - 6, 0);
            hg.addColorStop(0, `rgba(${accentRgb}, 0.06)`);
            hg.addColorStop(0.5, `rgba(${accentRgb}, 0.16)`);
            hg.addColorStop(1, `rgba(${accentRgb}, 0.06)`);
            ctx.fillStyle = hg;
        } else {
            ctx.fillStyle = 'rgba(22, 48, 86, 0.55)';
        }
        ctx.fillRect(panelX + 6, headerY - 14, panelW - 12, headBandH);

        ctx.fillStyle = o.subtitleColor;
        ctx.font = headingFont('small', true);
        for (const c of cols) {
            ctx.textAlign = c.align;
            ctx.fillText(c.label, left + c.x, headerY);
        }
        ctx.strokeStyle = `rgba(${accentRgb}, 0.45)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(panelX + 10, headerY + SPACE.sm + 3.5);
        ctx.lineTo(panelX + panelW - 10, headerY + SPACE.sm + 3.5);
        ctx.stroke();

        const emptyShade = lerpColor(o.rowDim, UI.bg, 0.35);

        // ランキングの数字・名前列は幾何学固定幅（Azeret Mono）で縦の桁を揃える
        ctx.font = tabularFont('body', true);
        for (let index = 0; index < slots; index++) {
            const entry = scores[index];
            const rowY = startY + index * lineH;

            // 交互の極薄ストライプ背景＋トップ3は左端に金・銀・銅のアクセントバー
            if (index % 2 === 0) {
                ctx.fillStyle = `rgba(${accentRgb}, 0.035)`;
                ctx.fillRect(panelX + 10, rowY - Math.round(lineH * 0.70), panelW - 20, lineH - 2);
            }
            if (entry && index < 3) {
                const medal = index === 0 ? UI.gold : (index === 1 ? UI.silver : UI.bronze);
                ctx.fillStyle = medal;
                ctx.fillRect(panelX + 10, rowY - Math.round(lineH * 0.62), 3, lineH - 6);
            }

            if (!entry) {
                // 空き枠。順位だけ残して他は罫で埋める。
                ctx.fillStyle = emptyShade;
                for (const c of cols) {
                    if (c.key === 'tries') continue; // 空き枠に T の点線は出さない（意味が無い）
                    ctx.textAlign = c.align;
                    ctx.fillText(c.key === 'rank' ? `${index + 1}.` : '·····', left + c.x, rowY);
                }
                continue;
            }

            const highlighted = index === o.highlightIndex
                && Math.floor(Date.now() / 200) % 2 === 0;
            const shade = lerpColor(o.rowBright, o.rowDim, Math.min(index / (slots - 1), 1));

            const values = {
                rank: `${index + 1}.`,
                score: String(entry.score),
                name: String(entry.name || ''),
                // tries が無い(旧データ)か 1(初回クリア)なら何も描かない。
                // セーブを使わない大多数の行を "T1" で汚さないため。
                tries: (Number(entry.tries) || 1) >= 2 ? `T${Number(entry.tries)}` : '',
                flag: flagEmoji(entry.country),
                mission: String(entry.mission),
                time: entry.clearTime ? String(entry.clearTime) : '—',
            };

            for (const c of cols) {
                const text = values[c.key];
                if (!text) continue;
                ctx.textAlign = c.align;
                if (highlighted) {
                    ctx.fillStyle = ROW_HIGHLIGHT;
                    ctx.fillText(text, left + c.x, rowY);
                } else {
                    this._metallicText(ctx, text, left + c.x, rowY, shade);
                }
            }
        }

        ctx.textAlign = 'center';
        this._drawStartHint(ctx);
        ctx.textAlign = 'left';
    },

    drawLocalRanking(ctx, scores, highlightIndex = -1, weekId = '') {
        this._drawRankingList(ctx, {
            scores, highlightIndex,
            title: '▌ LOCAL RANKING — THIS DEVICE',
            subtitle: `${weekId} · YOUR MACHINE`,
            bg: TIER.local.bg, titleColor: TIER.local.title, subtitleColor: TIER.local.subtitle,
            rowBright: TIER.local.rowBright, rowDim: TIER.local.rowDim,
        });
    },

    drawGlobalRanking(ctx, scores, highlightIndex = -1, weekId = '') {
        this._drawRankingList(ctx, {
            scores, highlightIndex,
            title: '◍ GLOBAL RANKING — THIS WEEK 🌐',
            subtitle: `${weekId} · WORLDWIDE`,
            bg: TIER.global.bg, titleColor: TIER.global.title, subtitleColor: TIER.global.subtitle,
            rowBright: TIER.global.rowBright, rowDim: TIER.global.rowDim,
        });
    },

    drawWallOfFame(ctx, fame) {
        const canvas = this.game.canvas;
        const W = canvas.width;
        const H = canvas.height;
        const cx = W / 2;
        const t = Date.now() * 0.001;
        const goldRgb = hexToRgbString(TIER.fame.title);

        // タイトルと共通のディープスペース背景＋ゴールドの環境ハロー（走査線1パス含む）
        drawTacticalBg(ctx, W, H, goldRgb, t);
        drawHeaderWings(ctx, cx, 32, 230, Math.min(520, W * 0.45), goldRgb);

        // 表題。この画面の主役なので最大サイズ＋クローム。
        ctx.font = headingFont('title', true);
        ctx.textAlign = 'center';
        this._metallicText(ctx, '✦ WALL OF FAME ✦', cx, 40, TIER.fame.title);

        // 副題は「表題の説明」であって見出しではない。小さく落ち着かせて、
        // 表題との大小差をはっきりさせる（以前は16px太字で週見出しと同格だった）。
        ctx.fillStyle = TIER.fame.subtitle;
        ctx.font = headingFont('small');
        ctx.fillText('WEEKLY CHAMPIONS', cx, 40 + SPACE.md + 2);

        if (!fame || fame.length === 0) {
            drawFrame(ctx, cx - 220, H / 2 - 42, 440, 84, `rgba(${goldRgb}, 0.45)`, {
                fill: UI.panelFill, radius: 10,
            });
            ctx.fillStyle = TIER.fame.subtitle;
            ctx.font = headingFont('sub', true);
            ctx.fillText('NO CHAMPIONS YET', cx, H / 2 + 6);
        } else {
            // 週ブロックを2列に並べる。1列だと画面の横半分以上が空くうえ、
            // 表示できる週数も半分になってしまう。
            const cols = FAME_COLUMNS;
            const blockW = FAME_BLOCK_WIDTH;
            const colGap = SPACE.xl + SPACE.md;
            const totalW = blockW * 2 + colGap;
            const left = Math.round((W - totalW) / 2);

            const areaTop = 40 + SPACE.md + SPACE.lg + SPACE.sm;
            const bottom = H - SPACE.xl;
            const blockH = SPACE.md + lineHeight('body') * 3 + SPACE.md;
            const rowsPerCol = Math.max(1, Math.floor((bottom - areaTop) / blockH));

            // 週数が少ないときは上に寄せず、縦に中央へ置く（下だけ大きく空くのを防ぐ）。
            const usedRows = Math.min(rowsPerCol, Math.ceil(fame.length / 2));
            const topY = areaTop + Math.floor(((bottom - areaTop) - usedRows * blockH) / 2);

            fame.slice(0, usedRows * 2).forEach((wk, i) => {
                const colIndex = Math.floor(i / usedRows);   // 先に縦を埋めてから隣の列へ
                const blockLeft = left + colIndex * (blockW + colGap);
                let y = topY + (i % usedRows) * blockH;

                // 各週ブロックをミニ・タクティカルグラスカードに収める
                const cardX = blockLeft - 14;
                const cardY = y - 16;
                const cardW = blockW + 28;
                const cardH = blockH - 8;
                drawFrame(ctx, cardX, cardY, cardW, cardH, `rgba(${goldRgb}, 0.36)`, {
                    fill: UI.panelFill, radius: 8, lineWidth: 1,
                });
                // 週カード上部のゴールドアクセントライン
                ctx.fillStyle = `rgba(${goldRgb}, 0.14)`;
                ctx.fillRect(cardX + 4, cardY + 3, cardW - 8, 19);
                ctx.fillStyle = TIER.fame.title;
                ctx.fillRect(cardX + 4, cardY + 3, 3, 19);

                // 週の見出しは「ラベル」。行より小さくして、序列を大きさで示す。
                ctx.textAlign = 'left';
                ctx.fillStyle = TIER.fame.title;
                ctx.font = tabularFont('small', true);
                ctx.fillText(wk.weekId, blockLeft, y);
                y += SPACE.md;

                // 3行しかないブロックの中で文字サイズを変えると行送りが混ざり
                // (18px→26px / 16px→23px)、ブロック全体が歪んで見える。
                // サイズは揃え、1位の強調は明るさ（クロームの階調）だけで示す。
                ctx.font = tabularFont('body', true);
                wk.entries.forEach((e, rank) => {
                    const shade = lerpColor(TIER.fame.rowBright, TIER.fame.rowDim, Math.min(rank / 2, 1));
                    const values = {
                        rank: `${rank + 1}.`,
                        score: String(e.score),
                        name: String(e.name || ''),
                        flag: flagEmoji(e.country),
                        // 週ランキング表と同じ規則。1（と旧データ）は空文字にして、
                        // 描画ループの `if (!text) continue;` に落とす
                        tries: (Number(e.tries) || 1) >= 2 ? `T${Number(e.tries)}` : '',
                    };
                    for (const c of cols) {
                        const text = values[c.key];
                        if (!text) continue;
                        ctx.textAlign = c.align;
                        this._metallicText(ctx, text, blockLeft + c.x, y, shade);
                    }
                    y += lineHeight('body');
                });
            });
        }

        ctx.textAlign = 'center';
        this._drawStartHint(ctx);
        ctx.textAlign = 'left';
    },

    /**
     * 面別ランキング。**上段がローカル（この端末）、下段がグローバル。**
     *
     * 片方だけを選んで出していたときは、オンラインに1件でも記録があれば自分の
     * 記録が画面から消えていた。ブラウザで遊ぶ以上つながっているのが普通なので、
     * それでは自分の記録がほぼ見られない。段を2つにすれば画面は増えない。
     *
     * @param {{local:{time:Array,score:Array}, global:{time:Array,score:Array}, online:boolean}} stageData
     */
    drawStageRankings(ctx, stageIndex, stageData, palette) {
        const canvas = this.game.canvas;
        const W = canvas.width;
        const H = canvas.height;
        const cx = W / 2;
        const t = Date.now() * 0.001;
        const L = STAGE_SCREEN;
        const stageNo = stageIndex + 1;
        // Brighten the (often dark) stage colour into a legible accent.
        const accent = lerpColor(palette.fill, '#ffffff', 0.55);
        const accentRgb = hexToRgbString(accent);

        // タイトルと共通のディープスペース＋面のアクセント光（走査線1パス含む）
        drawTacticalBg(ctx, W, H, accentRgb, t);
        drawHeaderWings(ctx, cx, 36, 130, Math.min(480, W * 0.42), accentRgb);

        // Title + subtitle
        ctx.textAlign = 'center';
        ctx.font = headingFont('title', true);
        this._metallicText(ctx, `STAGE ${stageNo}`, cx, 46, accent);
        ctx.fillStyle = lerpColor(palette.fill, '#ffffff', 0.45);
        ctx.font = headingFont('small', true);
        // 面の名前（ユーザーの指定 2026-11-07）。見出しの下の小さな行に添える（行を足すとシーンの帯 sceneTop 84 に食い込む）
        ctx.fillText(`${stageTitle(stageIndex)}  ·  THIS WEEK · TOP 5`, cx, 70);

        // Scene strip (full width) + 2026 タクティカル額装枠
        const sceneX = 40;
        const sceneW = W - 80;
        drawStageScene(ctx, sceneX, L.sceneTop, sceneW, L.sceneHeight, stageIndex, palette, Date.now());
        drawFrame(ctx, sceneX, L.sceneTop, sceneW, L.sceneHeight, `rgba(${accentRgb}, 0.55)`, { radius: 6, lineWidth: 1.5 });
        drawCornerBrackets(ctx, sceneX + 2, L.sceneTop + 2, sceneW - 4, L.sceneHeight - 4, accent, 12);

        // 文字の上に霧や雪が乗らないよう、シーン帯の直後（見出しと表の前）に重ねる（本編の「HUD の直前」と同じ関係）。
        this._drawDemoEnvironment(ctx, stageIndex);

        const local = stageData.local || { time: [], score: [] };
        const global = stageData.global || { time: [], score: [] };
        // 上段は手元の記録なので、通信の成否に関わらず「まだ無い」しかない。
        // 下段だけは、0件なのか繋がっていないのかで文言を変える（プレイヤーが
        // 取る行動が違う: 走れば載るのか、通信を疑うのか）。
        this._drawStageTier(ctx, L.tierTop, {
            label: '▌ LOCAL — THIS DEVICE', labelColor: TIER.local.title,
            data: local, accent, emptyText: 'NO RECORDS YET',
        });
        this._drawStageTier(ctx, L.tierTop + L.tierGap, {
            label: '◍ GLOBAL — WORLDWIDE 🌐', labelColor: TIER.global.title,
            data: global, accent, emptyText: stageData.online ? 'NO RECORDS YET' : 'OFFLINE',
        });

        ctx.textAlign = 'center';
        this._drawStartHint(ctx);
        ctx.textAlign = 'left';
    },

    /** 段（LOCAL / GLOBAL）1つぶん: タクティカル・グラスパネル＋見出しの帯＋タイム／スコア2列。 */
    _drawStageTier(ctx, headY, o) {
        const W = this.game.canvas.width;
        const L = STAGE_SCREEN;
        const [leftRatio, rightRatio] = L.columnCenters;
        const tableLeft = W * leftRatio - L.columnHalfWidth;
        const tableRight = W * rightRatio + L.columnHalfWidth;
        const tierRgb = hexToRgbString(o.labelColor);

        // 段全体をグラスパネルで囲う（上下段の境界と画面の統一感を明確にする）
        const panelX = Math.max(40, Math.round(tableLeft - 28));
        const panelW = Math.min(W - 80, Math.round(tableRight - tableLeft + 56));
        const panelY = headY - 18;
        const panelH = L.headerOffset + L.rowHeight * 5 + 28;
        drawFrame(ctx, panelX, panelY, panelW, panelH, `rgba(${tierRgb}, 0.45)`, {
            fill: UI.panelFill, radius: 10, lineWidth: 1.25,
        });
        drawCornerBrackets(ctx, panelX + 2, panelY + 2, panelW - 4, panelH - 4, o.labelColor, 10);

        // 見出しは中央に置き、左右へ罫を伸ばして段の切れ目にする。
        ctx.textAlign = 'center';
        ctx.font = headingFont('small', true);
        ctx.fillStyle = o.labelColor;
        ctx.fillText(o.label, W / 2, headY);

        const half = ctx.measureText(o.label).width / 2 + SPACE.md;
        ctx.strokeStyle = `rgba(${tierRgb}, 0.42)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(panelX + 18, headY - 4.5);
        ctx.lineTo(W / 2 - half, headY - 4.5);
        ctx.moveTo(W / 2 + half, headY - 4.5);
        ctx.lineTo(panelX + panelW - 18, headY - 4.5);
        ctx.stroke();

        const colHeadY = headY + L.headerOffset;
        this._drawStageColumn(ctx, {
            label: 'FASTEST TIME', rows: o.data.time || [], centerX: W * leftRatio,
            topY: colHeadY, accent: o.accent, isTime: true, emptyText: o.emptyText,
        });
        this._drawStageColumn(ctx, {
            label: 'HIGH SCORE', rows: o.data.score || [], centerX: W * rightRatio,
            topY: colHeadY, accent: o.accent, isTime: false, emptyText: o.emptyText,
        });

        // 2列の間の縦罫（段ごとに引く）
        ctx.strokeStyle = `rgba(${hexToRgbString(o.accent)}, 0.25)`;
        ctx.beginPath();
        ctx.moveTo(W / 2, colHeadY - SPACE.md);
        ctx.lineTo(W / 2, colHeadY + L.rowHeight * 5);
        ctx.stroke();
    },

    _drawStageColumn(ctx, o) {
        const { label, rows, centerX, topY, accent, isTime } = o;
        const accentRgb = hexToRgbString(accent);
        // Header
        ctx.textAlign = 'center';
        ctx.fillStyle = accent;
        ctx.font = headingFont('sub', true);
        ctx.fillText(label, centerX, topY);

        const startY = topY + STAGE_SCREEN.rowHeight;
        const lineH = STAGE_SCREEN.rowHeight;
        const left = centerX - STAGE_SCREEN.columnHalfWidth;
        if (rows.length === 0) {
            ctx.textAlign = 'center';
            ctx.fillStyle = UI.dim;
            ctx.font = headingFont('body');
            ctx.fillText(o.emptyText, centerX, startY + 16);
            ctx.textAlign = 'left';
            return;
        }
        ctx.textAlign = 'left';
        rows.forEach((entry, i) => {
            const y = startY + i * lineH;
            const rank = String(i + 1);
            const name = String(entry.name || '').substring(0, 8);
            const flag = flagEmoji(entry.country);
            const valStr = isTime ? formatClock(entry.timeMs) : String(entry.score).toLocaleString();

            // 1位行に極薄ハイライト帯＋交互ストライプ
            if (i === 0) {
                ctx.fillStyle = `rgba(${accentRgb}, 0.09)`;
                ctx.fillRect(left - 8, y - 19, 316, lineH - 4);
                ctx.fillStyle = UI.gold;
                ctx.fillRect(left - 8, y - 17, 3, lineH - 8);
            } else if (i % 2 === 0) {
                ctx.fillStyle = 'rgba(70, 150, 230, 0.04)';
                ctx.fillRect(left - 8, y - 19, 316, lineH - 4);
            }

            // Rank number in accent, dimmer for lower ranks.（数字・名前列は固定幅で揃える）
            ctx.font = tabularFont('body', true);
            ctx.fillStyle = lerpColor(accent, '#5a5a5a', Math.min(i / 4, 1) * 0.55);
            ctx.fillText(rank + '.', left, y);
            // Name (off-white) + flag
            ctx.fillStyle = UI.ink;
            ctx.fillText(name + (flag ? ' ' + flag : ''), left + 30, y);
            // Value, right-aligned within the column
            ctx.textAlign = 'right';
            ctx.fillStyle = isTime ? UI.ink : accent;
            ctx.fillText(valStr, left + 300, y);
            ctx.textAlign = 'left';
        });
    },
};

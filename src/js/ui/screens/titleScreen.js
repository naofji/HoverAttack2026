// ============================================
// Title & Stage Select Screens
// ============================================
//
// タイトル（ロゴ・縦メニュー・モード選択・キー凡例）と、面セレクト。
// どちらも「今どれを選んでいるか」を Game 側に聞いて描くだけで、
// 選択を動かすのは ui/flows/attractFlow.js。
//
// **項目の出し入れの判断元は Game.titleMenuItems() だけ**にしてある。
// 描画側で条件を書き直すと「行はあるのに決定しても何も起きない」が生まれる。
//
// **ScreenRenderer.prototype へ Object.assign で混ぜる前提**のオブジェクト
// リテラルで、`this` は ScreenRenderer を指す（理由は screens/miniMap.js の冒頭）。

import { STAGE_PALETTES } from '../../utils/Constants.js';
import { lerpColor } from '../../utils/color.js';
import { MODES, MODE_ORDER } from '../../utils/modes.js';
import { drawStageScene, stageTitle } from '../StageScene.js';
import {
    UI, font, displayFont, headingFont, glow, drawFrame, drawScreenBg,
    drawTacticalBg, drawHeaderWings, drawCornerBrackets, hexToRgbString,
} from '../theme.js';

export const TitleScreen = {
    drawTitleScreen(ctx) {
        const canvas = this.game.canvas;
        const W = canvas.width;
        const H = canvas.height;
        const now = Date.now();
        const t = now * 0.001;

        // 1) モダン SF ディープスペース背景＋透視遠近グリッド
        drawScreenBg(ctx, W, H);
        this._drawTitlePerspectiveGrid(ctx, W, H, t);

        // 2) 現行と同じ面の環境演出（雪・霧・水滴）を背後に重ねる
        this._drawDemoEnvironment(ctx, this._titleStageIndex());

        // 3) 2020年代ベクター・メタリックロゴ「HOVER ATTACK 2026」
        this._drawHeroLogo2026(ctx, W, H, t);

        // drawScreenBg がすでにホロライン（1パスぶん）を引いているため二重掛けしない
        this._drawTitleMenu(ctx, canvas);

        this._drawModeSelector(ctx, canvas);

        this._drawKeyLegend(ctx, canvas);
    },

    /** タイトル下部の透視遠近ホログリッドと浮遊パーティクル */
    _drawTitlePerspectiveGrid(ctx, W, H, t) {
        ctx.save();
        const horizonY = H * 0.56;
        const glowGrad = ctx.createRadialGradient(W / 2, horizonY, 10, W / 2, horizonY, W * 0.48);
        glowGrad.addColorStop(0, 'rgba(46, 230, 255, 0.16)');
        glowGrad.addColorStop(0.55, 'rgba(30, 100, 210, 0.06)');
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glowGrad;
        ctx.fillRect(0, horizonY - 220, W, 420);

        // 遠近ライン
        ctx.strokeStyle = 'rgba(46, 230, 255, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = -8; i <= 8; i++) {
            const topX = W / 2 + i * 56;
            const botX = W / 2 + i * 210;
            ctx.moveTo(topX, horizonY);
            ctx.lineTo(botX, H);
        }
        const scroll = (t * 0.45) % 1;
        for (let r = 0; r < 8; r++) {
            const k = Math.pow((r + scroll) / 8, 1.85);
            const y = horizonY + k * (H - horizonY);
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
        }
        ctx.stroke();

        // 浮遊する光のダスト
        for (let i = 0; i < 28; i++) {
            const px = ((i * 197.3 + t * (14 + (i % 5) * 6)) % W + W) % W;
            const py = ((i * 89.7 + Math.sin(t * 0.8 + i) * 28) % (H * 0.72) + H * 0.72) % (H * 0.72);
            const alpha = 0.16 + 0.24 * Math.abs(Math.sin(t * 1.6 + i * 1.3));
            ctx.fillStyle = (i % 4 === 0) ? `rgba(255, 195, 75, ${alpha})` : `rgba(80, 225, 255, ${alpha})`;
            ctx.beginPath();
            ctx.arc(px, py, (i % 3 === 0) ? 2.1 : 1.3, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    },

    /** HOVER ATTACK 2026 メインエンブレム（メタリックグラデ＋スキャン光沢＋2026バッジ） */
    _drawHeroLogo2026(ctx, W, H, t) {
        const cx = W / 2;
        const baseY = Math.round(H * 0.30);

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // 背後のエネルギーハロー
        const halo = ctx.createRadialGradient(cx, baseY + 12, 16, cx, baseY + 12, 420);
        halo.addColorStop(0, 'rgba(46, 230, 255, 0.22)');
        halo.addColorStop(0.5, 'rgba(28, 110, 220, 0.08)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.fillRect(cx - 440, baseY - 110, 880, 250);

        // 上部タクティカルヘッダ
        ctx.font = headingFont('micro', true);
        ctx.fillStyle = 'rgba(134, 185, 230, 0.85)';
        ctx.fillText('NEXT-GEN TACTICAL MECH ASSAULT // HD EDITION', cx, baseY - 62);

        // 左右のウイング装飾ライン
        const wingGradL = ctx.createLinearGradient(cx - 390, 0, cx - 180, 0);
        wingGradL.addColorStop(0, 'rgba(46, 230, 255, 0)');
        wingGradL.addColorStop(1, 'rgba(46, 230, 255, 0.65)');
        ctx.strokeStyle = wingGradL;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx - 390, baseY - 62);
        ctx.lineTo(cx - 190, baseY - 62);
        ctx.stroke();

        const wingGradR = ctx.createLinearGradient(cx + 180, 0, cx + 390, 0);
        wingGradR.addColorStop(0, 'rgba(46, 230, 255, 0.65)');
        wingGradR.addColorStop(1, 'rgba(46, 230, 255, 0)');
        ctx.strokeStyle = wingGradR;
        ctx.beginPath();
        ctx.moveTo(cx + 190, baseY - 62);
        ctx.lineTo(cx + 390, baseY - 62);
        ctx.stroke();

        // メインタイトル「HOVER ATTACK」
        ctx.font = displayFont(72, 900);
        // 立体ドロップシャドウ層
        ctx.fillStyle = 'rgba(4, 12, 28, 0.92)';
        ctx.fillText('HOVER ATTACK', cx + 4, baseY + 5);

        // 強いシアンアウトライン発光
        glow(ctx, '#2EE6FF', 'hard');
        ctx.strokeStyle = 'rgba(46, 230, 255, 0.72)';
        ctx.lineWidth = 2.5;
        ctx.strokeText('HOVER ATTACK', cx, baseY);

        // メタリック縦グラデーション本体
        const metalGrad = ctx.createLinearGradient(cx, baseY - 38, cx, baseY + 34);
        metalGrad.addColorStop(0.0, '#FFFFFF');
        metalGrad.addColorStop(0.35, '#DDF6FF');
        metalGrad.addColorStop(0.52, '#6EC8F5');
        metalGrad.addColorStop(0.68, '#CBEBFF');
        metalGrad.addColorStop(1.0, '#4B82BA');
        ctx.shadowBlur = 0;
        ctx.fillStyle = metalGrad;
        ctx.fillText('HOVER ATTACK', cx, baseY);

        // 斜めスペキュラ光沢スキャン（5秒周期でロゴ表面をキラリと走る）
        const sweepPhase = (t * 0.28) % 1;
        const sweepX = cx - 440 + sweepPhase * 880;
        const sheenGrad = ctx.createLinearGradient(sweepX - 70, baseY - 40, sweepX + 70, baseY + 40);
        sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        sheenGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.42)');
        sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sheenGrad;
        ctx.fillText('HOVER ATTACK', cx, baseY);

        // 「2026」エンブレムバッジ（ロゴ直下にシャープに配置）
        const badgeW = 166;
        const badgeH = 38;
        const bx = cx - badgeW / 2;
        const by = baseY + 44;

        // バッジ左右のアクセントバー
        ctx.strokeStyle = 'rgba(255, 185, 48, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx - 260, by + badgeH / 2);
        ctx.lineTo(bx - 12, by + badgeH / 2);
        ctx.moveTo(bx + badgeW + 12, by + badgeH / 2);
        ctx.lineTo(cx + 260, by + badgeH / 2);
        ctx.stroke();

        // カットコーナーのアンバー発光プレート
        const badgeGrad = ctx.createLinearGradient(bx, by, bx + badgeW, by + badgeH);
        badgeGrad.addColorStop(0, 'rgba(255, 170, 30, 0.24)');
        badgeGrad.addColorStop(0.5, 'rgba(255, 210, 75, 0.34)');
        badgeGrad.addColorStop(1, 'rgba(255, 145, 20, 0.22)');
        drawFrame(ctx, bx, by, badgeW, badgeH, UI.accent, {
            fill: badgeGrad, glow: 'mid', radius: 9, lineWidth: 1.8,
        });

        ctx.font = displayFont(26, 800);
        glow(ctx, '#FFB930', 'mid');
        const yearGrad = ctx.createLinearGradient(cx, by + 4, cx, by + badgeH - 4);
        yearGrad.addColorStop(0, '#FFF8D6');
        yearGrad.addColorStop(0.55, '#FFD34D');
        yearGrad.addColorStop(1, '#FF961F');
        ctx.fillStyle = yearGrad;
        ctx.fillText('2026', cx, by + badgeH / 2 + 1);

        ctx.restore();
    },

    /**
     * タイトルの縦メニュー。**使えない項目は並べない**ので、出ている行は必ず
     * 選べる（Game.titleMenuItems() が唯一の判断元。描画側で条件を書き直すと、
     * 「行はあるのに決定しても何も起きない」がまた生まれる）。
     *
     * CONTINUE には**どの面・どのモードから再開するのかを必ず書く** — 再開時は
     * モードが保存値へ固定されるので、A/D で選んだモードとの食い違いを先に見せる。
     *
     * 縦位置: ロゴの下端（canvas.height/3 - 40 から 5行×18px ≒ 高さ720で 272）と、
     * モードセレクタの見出し `[ A / D ] SELECT MODE`(-108) の間に置く。
     * 3項目・行間28pxで -230..-174。
     */
    _drawTitleMenu(ctx, canvas) {
        const items = this.game.titleMenuItems();
        const selected = this.game.selectedTitleItem();
        const cx = canvas.width / 2;
        const top = canvas.height - 230;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = headingFont('sub', true);

        // 目印の位置は**一番長い項目を実測して**決める。
        // 当初は中央から ±190px の固定値だったが、CONTINUE 行は
        // 「CONTINUE - STAGE 7 / NEWTYPE  (TRY 12)」で 38 文字ほどになり、
        // 18px 等幅だと片側 205px を超えて目印に文字がかぶった（実機の指摘）。
        // **行ごとの幅に合わせない**のは、上下に動かすたび目印が寄ったり離れたり
        // して落ち着かないため。一番長い項目に合わせて固定する。
        const widest = Math.max(...items.map((k) => ctx.measureText(this._titleMenuLabel(k)).width));
        // 24px は目印と文字の間の余白（font('sub') の1文字幅 ≒ 11px の約2文字分）
        const markerGap = widest / 2 + 24;

        items.forEach((key, i) => {
            const on = key === selected;
            const y = top + i * 28;
            ctx.font = headingFont('sub', true);
            if (on) {
                ctx.fillStyle = UI.gold;
                glow(ctx, UI.gold, 'mid');
            } else {
                ctx.fillStyle = UI.dim;
                ctx.shadowBlur = 0;
            }
            ctx.fillText(this._titleMenuLabel(key), cx, y);
            if (on) {
                // 左右に置くのは、項目の文字数がまちまちで下線だと長さが揃わないため
                ctx.fillText('\u25B6', cx - markerGap, y);
                ctx.fillText('\u25C0', cx + markerGap, y);
            }
        });
        ctx.restore();
        ctx.textAlign = 'left';
    },

    _titleMenuLabel(key) {
        if (key === 'continue') {
            const s = this.game.saveManager.save;
            const modeLabel = MODES[s.mode] ? MODES[s.mode].label : s.mode;
            return `CONTINUE - STAGE ${s.missionsCompleted + 1} / ${modeLabel}  (TRY ${s.tries})`;
        }
        if (key === 'stageSelect') return 'STAGE SELECT';
        return 'START';
    },

    /**
     * 操作の凡例。**キーの役割は画面をまたいで固定**（A/D=横の選択、
     * W/S=縦の選択、ENTER=決定）なので、タイトルで一度見せれば他の画面でも通じる。
     * 以前あった `PRESS ENTER TO START` の位置(-20)をそのまま使う。
     */
    _drawKeyLegend(ctx, canvas) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = font('small', true);
        ctx.fillStyle = UI.dim;
        ctx.fillText('[W][S] / [\u2191][\u2193] SELECT    [A][D] MODE    [ENTER] DECIDE', canvas.width / 2, canvas.height - 20);
        ctx.restore();
        ctx.textAlign = 'left';
    },

    /**
     * 面セレクト。**デモの巡回には入れない**ので、位置ドットは出さない。
     *
     * 面別ランキング画面と同じ言語で見せる ── 左に面の一覧、右に選んでいる面の
     * `drawStageScene()`（洞窟の色が面ごとに変わり、自機とその面の敵が撃ち合う）。
     * 番号だけを並べた版から作り直したのは、色とキャラクターが無いと
     * 「何面がどんな面か」が思い出せず選べないため（ユーザーの指摘）。
     *
     * **未到達の面は番号も敵の名前も伏せる。** このリポジトリは未到達の面と
     * その敵を驚きとして取っておく方針（面別ランキング画面の出現ゲートも同じ理由）。
     */
    drawStageSelect(ctx) {
        const canvas = this.game.canvas;
        const W = canvas.width;
        const H = canvas.height;
        const max = this.game.saveManager.reached;
        const picked = this.game.stageSelectIndex;
        const palette = STAGE_PALETTES[picked - 1] || STAGE_PALETTES[0];
        // 面の色はどれも暗いので、文字に使うぶんは白へ寄せて読めるようにする
        // （面別ランキング画面と同じ 0.55）
        const accent = lerpColor(palette.fill, '#ffffff', 0.55);
        const accentRgb = hexToRgbString(accent);
        const t = Date.now() * 0.001;

        // タイトル・デモ・ランキングと共通の 2026 年版ディープスペース＋透視ホログリッド背景（走査線1パス含む）
        drawTacticalBg(ctx, W, H, accentRgb, t);
        drawHeaderWings(ctx, W / 2, 46, 175, Math.min(480, W * 0.44), accentRgb);

        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = headingFont('title', true);
        this._metallicText(ctx, 'STAGE SELECT', W / 2, 56, accent);
        ctx.fillStyle = UI.info;
        ctx.font = headingFont('small', true);
        ctx.fillText('TIME ATTACK \u00B7 RECORDED IN STAGE RANKINGS ONLY', W / 2, 82);
        ctx.restore();

        // 左のステージ一覧をグラスパネルに収める
        const listCenterX = W * 0.22;
        const listPanelX = listCenterX - 166;
        const listPanelW = 392;
        drawFrame(ctx, listPanelX, 114, listPanelW, STAGE_PALETTES.length * 34 + 36, `rgba(${accentRgb}, 0.45)`, {
            fill: UI.panelFill, radius: 10, lineWidth: 1.25,
        });
        drawCornerBrackets(ctx, listPanelX + 2, 116, listPanelW - 4, STAGE_PALETTES.length * 34 + 32, accent, 10);

        this._drawStageSelectList(ctx, listCenterX, 140, max, picked, accent);

        // 右半分にシーン。幅は画面の 46%、高さはシーンの作りに合わせて 150px
        // （面別ランキング画面と同じ高さ。それ以上潰すと脚や砲塔が読めない）
        const sceneW = Math.round(W * 0.46);
        const sceneX = Math.round(W * 0.5);
        drawFrame(ctx, sceneX - 12, 134, sceneW + 24, 282, `rgba(${accentRgb}, 0.45)`, {
            fill: UI.panelFill, radius: 10, lineWidth: 1.25,
        });
        drawStageScene(ctx, sceneX, 150, sceneW, 150, picked - 1, palette, Date.now());
        drawFrame(ctx, sceneX, 150, sceneW, 150, `rgba(${accentRgb}, 0.60)`, { radius: 6, lineWidth: 1.5 });
        drawCornerBrackets(ctx, sceneX + 2, 152, sceneW - 4, 146, accent, 12);

        ctx.save();
        ctx.textAlign = 'center';
        const midX = sceneX + sceneW / 2;
        ctx.font = headingFont('head', true);
        ctx.fillStyle = accent;
        glow(ctx, accent, 'mid');
        ctx.fillText(`STAGE ${picked}`, midX, 336);
        ctx.restore();

        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = headingFont('sub', true);
        ctx.fillStyle = UI.ink;
        ctx.fillText(stageTitle(picked - 1), midX, 366);
        ctx.font = headingFont('small');
        ctx.fillStyle = UI.dim;
        ctx.fillText(MODES[this.game.mode].label, midX, 392);
        ctx.restore();

        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = font('small', true);
        ctx.fillStyle = UI.dim;
        ctx.fillText('[W][S] / [\u2191][\u2193] SELECT    [ENTER] START    [ESC] BACK', W / 2, H - 20);
        ctx.restore();

        this._drawDemoEnvironment(ctx, picked - 1);

        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
    },

    /**
     * 面セレクトの一覧。7行を必ず描き、未到達の面は伏せ字にする ── 行数が
     * 増減すると「あと何面あるのか」が読めず、解放の手応えも消えるため。
     */
    _drawStageSelectList(ctx, centerX, topY, max, picked, accent) {
        const LINE_H = 34;
        ctx.save();
        ctx.textBaseline = 'middle';
        for (let n = 1; n <= STAGE_PALETTES.length; n++) {
            const y = topY + (n - 1) * LINE_H;
            const locked = n > max;
            const on = n === picked;

            if (on) {
                // 選択中の帯。面の色をそのまま敷くと暗すぎて読めないので、
                // 黒へ寄せた帯＋左端に面の色の縦棒を立てる
                ctx.fillStyle = lerpColor(STAGE_PALETTES[n - 1].fill, '#000000', 0.55);
                // 幅 360: 面の名前（一番長い 'FORTRESS (CRUISE MISSILE)' 25字 × body 16px × 0.6 ≒ 240px）が
                // 文字の始まり centerX-92 から収まるように 300 から広げた。右端 centerX+210 は 960 幅でも
                // シーン（W*0.5 から）に掛からない（tests/stage-select.test.js）
                ctx.fillRect(centerX - 150, y - 15, 360, 30);
                ctx.fillStyle = accent;
                ctx.fillRect(centerX - 150, y - 15, 4, 30);
            }

            ctx.textAlign = 'right';
            ctx.font = headingFont('sub', true);
            ctx.fillStyle = locked ? UI.faint : (on ? accent : UI.dim);
            ctx.fillText(locked ? '-' : String(n), centerX - 110, y);

            ctx.textAlign = 'left';
            ctx.font = font('body', true);
            if (locked) {
                ctx.fillStyle = UI.faint;
                ctx.fillText('- - -', centerX - 92, y);
            } else {
                ctx.fillStyle = on ? UI.ink : UI.dim;
                ctx.fillText(stageTitle(n - 1), centerX - 92, y);
            }
        }
        ctx.restore();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
    },

    /**
     * Both modes are drawn side by side so the choice — and which side you are
     * on — is visible at a glance; the picked one gets its colour, a framed box
     * and a glow, the other is dimmed back to near-background grey.
     */
    _drawModeSelector(ctx, canvas) {
        const rowY = canvas.height - 74;
        const GAP = 44;
        const LABEL_FONT = headingFont('head', true);

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Key hint, so the selection is discoverable without pressing anything.
        ctx.font = headingFont('micro');
        ctx.fillStyle = UI.faint;
        ctx.fillText('[ A / D ]  SELECT MODE', canvas.width / 2, rowY - 34);

        // Lay the labels out around the centre of the canvas.
        ctx.font = LABEL_FONT;
        const widths = MODE_ORDER.map((key) => ctx.measureText(MODES[key].label).width);
        const rowWidth = widths.reduce((a, b) => a + b, 0) + GAP * (MODE_ORDER.length - 1);
        let x = (canvas.width - rowWidth) / 2;

        MODE_ORDER.forEach((key, i) => {
            const mode = MODES[key];
            const width = widths[i];
            const centerX = x + width / 2;
            const selected = key === this.game.mode;

            if (selected) {
                const boxW = width + 34;
                const boxH = 38;

                // 選択中は面取りフレーム＋発光で示す。角丸は使わない。
                drawFrame(ctx, centerX - boxW / 2, rowY - boxH / 2, boxW, boxH,
                    mode.color, { fill: UI.panelFill, glow: 'mid', radius: 6 });

                ctx.save();
                ctx.font = LABEL_FONT;
                ctx.fillStyle = mode.color;
                glow(ctx, mode.color, 'soft');
                ctx.fillText(mode.label, centerX, rowY);
                ctx.restore();
            } else {
                ctx.font = LABEL_FONT;
                ctx.fillStyle = UI.faint;
                ctx.fillText(mode.label, centerX, rowY);
            }

            x += width + GAP;
        });

        // Arrows flanking the row, so it reads as a left/right selection.
        const rowLeft = (canvas.width - rowWidth) / 2;
        ctx.font = font('sub', true);
        ctx.fillStyle = UI.dim;
        ctx.fillText('◀', rowLeft - 34, rowY);
        ctx.fillText('▶', rowLeft + rowWidth + 34, rowY);

        // What the selected mode actually changes.
        ctx.font = font('small');
        ctx.fillStyle = UI.dim;
        ctx.fillText(MODES[this.game.mode].desc, canvas.width / 2, rowY + 32);

        ctx.restore();
    },
};

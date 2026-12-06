// ============================================
// How To Play Screen
// ============================================
//
// 遊び方の2ページ（デモループの中で10秒ずつ切り替わる）。
// 1ページ目が目的とルールとアイテム、2ページ目が操作図。
//
// **ScreenRenderer.prototype へ Object.assign で混ぜる前提**のオブジェクト
// リテラルで、`this` は ScreenRenderer を指す（理由は screens/miniMap.js の冒頭）。

import { RepairKit } from '../../entities/RepairKit.js';
import { AutoAimUnit } from '../../entities/AutoAimUnit.js';
import { MissileKit } from '../../entities/MissileKit.js';
import { OverdriveKit } from '../../entities/OverdriveKit.js';
import { drawControlsDiagram, controlsDiagramHeight } from '../controlsDiagram.js';
import {
    UI, SPACE, lineHeight, displayFont, headingFont, tabularFont, glow,
    drawFrame, drawPanel, drawTacticalBg, drawHeaderWings, hexToRgbString,
} from '../theme.js';
import { PANEL_HEAD, PANEL_PAD, panelHeight, panelContentTop } from './layout.js';

/**
 * 遊び方画面の ITEMS パネルに並べる拾い物。
 *
 * ここが「拾えるもの」の一覧そのもの。アイテムを増やしたらこの表に1行足す。
 * パネルの高さも行数から求めるので、足すだけでレイアウトが追従する。
 * アイコンは type で dummyKits を引き、実物のアイテムを描く。
 * 色はタイトル・UI テーマと調和する 2026 年版ネオタクティカル発色に統一している。
 */
const ITEM_GUIDE = [
    { type: 'missile',   color: '#FF5E6C', name: 'MISSILE SUPPLY KIT', desc: 'FULLY RESTORES YOUR MISSILE AMMO UPON PICKUP.' },
    { type: 'overdrive', color: '#FFD644', name: 'OVERDRIVE KIT',      desc: 'RARE DROP FROM HEAVY. FULL AMMO/GRENADES, INFINITE AMMO, NO RELOAD & HALF DAMAGE.' },
    { type: 'autoaim',   color: '#FF9E3D', name: 'AUTO-AIM UNIT',      desc: 'ENABLES AUTO-AIM FOR A LIMITED TIME. (DROPPED BY ARTILLERY)' },
    { type: 'repair',    color: '#48F09B', name: 'CARRIER REPAIR KIT', desc: 'REPAIRS CARRIER HP WHEN DOCKED. +1 CARRIER LIFE (MAX 5, THEN +1 ATTACKER). (RIVAL)' },
];

/**
 * 両ページ共通のパネル幅。**2ページは10秒ごとに入れ替わるので、幅が違うと
 * 枠が伸び縮みして見える。** 4:3 のころの 800 が 16:9 (1366px) でも残っていて
 * 画面の 58% しか使っていなかった（実機の指摘）。1140 で左右の余白は 113px ずつ。
 */
const PANEL_W = 1140;

/**
 * パネルの内側、本文の左端までの余白。**2ページで同じ値**を使う
 * （切り替わったときに本文の左端が動くと、枠まで動いたように見える）。
 * 値は2ページ目の図がもともと使っていた PANEL_PAD + SPACE.md と同じ。
 */
const TEXT_PAD = PANEL_PAD + SPACE.md;

/** 2ページ目の操作図の倍率。1.0 は設定画面のオーバーレイの大きさ。 */
const CONTROLS_SCALE = 1.5;

/**
 * 2026年版 操作説明デモ画面のタクティカルヘッダ。
 * タイトル画面のロゴと同じ Orbitron メタリック＋ウイング装飾＋ページ進捗インジケータで統一する。
 */
function drawHowToPlayHeader(ctx, W, cx, panelX, panelRight, page, t) {
    const headerY = 44;
    ctx.save();

    // 上部中央の淡いシアン環境ハロー
    if (typeof ctx.createRadialGradient === 'function') {
        const halo = ctx.createRadialGradient(cx, headerY, 12, cx, headerY, 340);
        halo.addColorStop(0, 'rgba(46, 230, 255, 0.18)');
        halo.addColorStop(0.55, 'rgba(26, 98, 198, 0.06)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.fillRect(cx - 340, 0, 680, 96);
    }

    // 左右のウイング装飾ライン（タイトル・ランキングと完全共通のモチーフ）
    drawHeaderWings(ctx, cx, headerY, 165, cx - (panelX + 140), '46, 230, 255');

    // 左端: ブリーフィング識別ラベル（パネル幅内に収める）
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = headingFont('micro', true);
    ctx.fillStyle = 'rgba(134, 165, 198, 0.78)';
    ctx.fillText('BRIEFING // HA-26', panelX + 4, headerY);

    // 右端: ページ番号と2段プログレスピル（10秒ごとの2ページ構成を一目で伝える）
    const pageTag = page === 0 ? 'PAGE 01 / 02' : 'PAGE 02 / 02';
    ctx.textAlign = 'right';
    ctx.fillStyle = UI.info;
    ctx.fillText(pageTag, panelRight - 4, headerY - 8);
    const pillW = 34;
    const pillGap = 6;
    const pillsX = panelRight - 4 - (pillW * 2 + pillGap);
    for (let i = 0; i < 2; i++) {
        const active = i === page;
        ctx.fillStyle = active ? UI.ok : 'rgba(59, 81, 110, 0.55)';
        ctx.fillRect(pillsX + i * (pillW + pillGap), headerY + 3, pillW, 4);
    }

    // 中央メイン見出し: Orbitron メタリックグラデーション＋シアン発光
    ctx.textAlign = 'center';
    ctx.font = displayFont(30, 900);
    ctx.fillStyle = 'rgba(4, 12, 28, 0.90)';
    ctx.fillText('HOW TO PLAY', cx + 2, headerY + 2);

    glow(ctx, UI.ok, 'soft');
    ctx.strokeStyle = 'rgba(46, 230, 255, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeText('HOW TO PLAY', cx, headerY);
    ctx.shadowBlur = 0;

    if (typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(cx, headerY - 16, cx, headerY + 14);
        g.addColorStop(0.0, '#FFFFFF');
        g.addColorStop(0.42, '#DDF6FF');
        g.addColorStop(0.60, '#62D8FF');
        g.addColorStop(1.0, '#3D78B2');
        ctx.fillStyle = g;
    } else {
        ctx.fillStyle = UI.ok;
    }
    ctx.fillText('HOW TO PLAY', cx, headerY);

    // 繊細な光沢スキャン
    if (typeof ctx.createLinearGradient === 'function') {
        const sweep = ((t * 0.35) % 1) * 320 - 160;
        const sheen = ctx.createLinearGradient(cx + sweep - 36, headerY - 16, cx + sweep + 36, headerY + 16);
        sheen.addColorStop(0, 'rgba(255, 255, 255, 0)');
        sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.35)');
        sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sheen;
        ctx.fillText('HOW TO PLAY', cx, headerY);
    }

    ctx.restore();
}

/**
 * 2026年版 HA-26 自機（ボトムズAT風ドーム頭・3連ターレットレンズ・球形肩）のミニチュア。
 * 1ページ目のドッキング図解で、旧四角ドット絵の代わりに現行2026デザインを描く。
 */
function drawMiniAttacker2026(ctx, cx, cy, hoverGlow) {
    ctx.save();
    ctx.translate(cx, cy);

    // 背部バーナーとホバー噴射炎
    ctx.fillStyle = '#536270';
    ctx.fillRect(-11, -3, 5, 10);
    ctx.fillStyle = '#33404C';
    ctx.fillRect(-10, 6, 4, 3);
    if (typeof ctx.createLinearGradient === 'function') {
        const jet = ctx.createLinearGradient(-8, 9, -8, 18);
        jet.addColorStop(0, `rgba(190, 250, 255, ${0.85 * hoverGlow})`);
        jet.addColorStop(0.5, `rgba(46, 220, 255, ${0.55 * hoverGlow})`);
        jet.addColorStop(1, 'rgba(46, 220, 255, 0)');
        ctx.fillStyle = jet;
    } else {
        ctx.fillStyle = 'rgba(46, 220, 255, 0.7)';
    }
    ctx.beginPath();
    ctx.moveTo(-10, 9);
    ctx.lineTo(-6, 9);
    ctx.lineTo(-8, 17 + hoverGlow * 3);
    ctx.closePath();
    ctx.fill();

    // 脚部（ミリタリーオリーブ装甲＋グライディングホイール）
    ctx.fillStyle = '#4B5B4A';
    ctx.fillRect(-4, 7, 4, 7);
    ctx.fillRect(1, 7, 4, 7);
    ctx.fillStyle = '#364237';
    ctx.fillRect(-5, 13, 5, 3);
    ctx.fillRect(1, 13, 5, 3);

    // 胴体（AT風フロントハッチ＋オリーブグリーン立体グラデ）
    if (typeof ctx.createLinearGradient === 'function') {
        const bodyG = ctx.createLinearGradient(-6, -4, 6, 8);
        bodyG.addColorStop(0, '#8FA289');
        bodyG.addColorStop(0.5, '#687A65');
        bodyG.addColorStop(1, '#445243');
        ctx.fillStyle = bodyG;
    } else {
        ctx.fillStyle = '#687A65';
    }
    ctx.fillRect(-6, -4, 12, 11);
    ctx.fillStyle = 'rgba(220, 240, 220, 0.28)';
    ctx.fillRect(-5, -3, 10, 2);

    // ドーム頭＋シアン発光ターレットレンズ
    ctx.fillStyle = '#7D9079';
    ctx.beginPath();
    ctx.arc(0, -6, 5.5, Math.PI, 0);
    ctx.lineTo(5.5, -4);
    ctx.lineTo(-5.5, -4);
    ctx.closePath();
    ctx.fill();
    // ターレットバイザー
    ctx.fillStyle = '#253238';
    ctx.fillRect(0, -8, 6, 3.5);
    ctx.fillStyle = '#38F2FF';
    ctx.beginPath();
    ctx.arc(3.5, -6.2, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // 球形肩アーマー＋ヘビーマシンガン
    ctx.fillStyle = '#7C8E78';
    ctx.beginPath();
    ctx.arc(2, -1, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3C4652';
    ctx.fillRect(4, 0, 11, 3.2);
    ctx.fillStyle = '#68788C';
    ctx.fillRect(13, 0.8, 5, 1.6);

    ctx.restore();
}

/**
 * 2026年版 母艦（多面体装甲ハル＋金色ドッキングデッキ＋シアン誘導スラスター）のミニチュア。
 */
function drawMiniCarrier2026(ctx, cx, cy, pulse) {
    ctx.save();
    ctx.translate(cx, cy);

    // 4基の青白スラスター噴射
    const nozzles = [-22, -9, 9, 22];
    for (const nx of nozzles) {
        if (typeof ctx.createLinearGradient === 'function') {
            const tg = ctx.createLinearGradient(nx, 8, nx, 16);
            tg.addColorStop(0, `rgba(170, 245, 255, ${0.85 * pulse})`);
            tg.addColorStop(1, 'rgba(40, 180, 255, 0)');
            ctx.fillStyle = tg;
        } else {
            ctx.fillStyle = 'rgba(46, 220, 255, 0.7)';
        }
        ctx.fillRect(nx - 2.5, 7, 5, 6 + pulse * 3);
    }

    // 下部装甲ハル（多面体シルエット）
    if (typeof ctx.createLinearGradient === 'function') {
        const hullG = ctx.createLinearGradient(0, -2, 0, 9);
        hullG.addColorStop(0, '#3C6EA8');
        hullG.addColorStop(0.55, '#224778');
        hullG.addColorStop(1, '#12284A');
        ctx.fillStyle = hullG;
    } else {
        ctx.fillStyle = '#224778';
    }
    ctx.beginPath();
    ctx.moveTo(-27, 0);
    ctx.lineTo(27, 0);
    ctx.lineTo(23, 8);
    ctx.lineTo(-23, 8);
    ctx.closePath();
    ctx.fill();

    // 上部レッドアクセント装甲
    ctx.fillStyle = '#B8323A';
    ctx.beginPath();
    ctx.moveTo(-22, -4);
    ctx.lineTo(22, -4);
    ctx.lineTo(26, 1);
    ctx.lineTo(-26, 1);
    ctx.closePath();
    ctx.fill();

    // 左右エンジンポッド
    ctx.fillStyle = '#2E5B94';
    ctx.fillRect(-29, 0, 5, 7);
    ctx.fillRect(24, 0, 5, 7);

    // 金色ドッキングデッキ＋誘導ビーコン
    ctx.fillStyle = '#D49A18';
    ctx.fillRect(-14, -7, 28, 3.5);
    ctx.fillStyle = '#FFE066';
    ctx.fillRect(-13, -7, 26, 1.2);
    // 艦橋シアンウィンドウ
    ctx.fillStyle = '#42E8FF';
    ctx.fillRect(-4, -2.5, 8, 2.2);

    ctx.restore();
}

/**
 * 1ページ目 BASIC RULES 右側のドッキング図解（2026年版ホログラム仕様）。
 * テスト契約（roundRect の高さ 115・右端インセット 20..60px）を保ちつつライブ演出を加える。
 */
function drawDockingDiagram2026(ctx, illustX, illustTop, illustW, illustH, t) {
    const midX = illustX + illustW / 2;

    // ホログラム背景枠（高さ 115 の roundRect 契約を維持）
    drawFrame(ctx, illustX, illustTop, illustW, illustH, 'rgba(46, 230, 255, 0.38)', {
        fill: 'rgba(6, 16, 34, 0.88)',
        radius: 6,
    });

    ctx.save();
    // 内側の微細なレーダーグリッド
    ctx.strokeStyle = 'rgba(46, 230, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = illustX + 20; gx < illustX + illustW; gx += 20) {
        ctx.moveTo(gx, illustTop + 4);
        ctx.lineTo(gx, illustTop + illustH - 4);
    }
    for (let gy = illustTop + 20; gy < illustTop + illustH; gy += 20) {
        ctx.moveTo(illustX + 4, gy);
        ctx.lineTo(illustX + illustW - 4, gy);
    }
    ctx.stroke();

    // ドッキングベイの誘導光柱（母艦デッキから上へ淡く伸びる）
    const pulse = 0.78 + 0.22 * Math.sin(t * 4.2);
    if (typeof ctx.createLinearGradient === 'function') {
        const beam = ctx.createLinearGradient(midX, illustTop + 36, midX, illustTop + 86);
        beam.addColorStop(0, 'rgba(46, 230, 255, 0.02)');
        beam.addColorStop(0.7, `rgba(46, 230, 255, ${0.14 * pulse})`);
        beam.addColorStop(1, `rgba(255, 200, 64, ${0.24 * pulse})`);
        ctx.fillStyle = beam;
        ctx.fillRect(midX - 18, illustTop + 36, 36, 48);
    }

    // 流れる3連誘導シェブロン（上から下へドッキング方向を示す）
    const flow = (t * 2.4) % 1;
    for (let i = 0; i < 3; i++) {
        const p = (i / 3 + flow) % 1;
        const cy = illustTop + 44 + p * 28;
        const alpha = Math.sin(p * Math.PI) * 0.92;
        ctx.strokeStyle = `rgba(255, 195, 58, ${alpha})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(midX - 7, cy - 3);
        ctx.lineTo(midX, cy + 3);
        ctx.lineTo(midX + 7, cy - 3);
        ctx.stroke();
    }

    // ゆっくりホバリングする HA-26 自機と下の母艦
    const hoverBob = Math.sin(t * 3.2) * 2.4;
    drawMiniAttacker2026(ctx, midX, illustTop + 25 + hoverBob, pulse);
    drawMiniCarrier2026(ctx, midX, illustTop + 87, pulse);

    // 右上・左下のミニコーナーブラケット＋ステータス表記
    ctx.strokeStyle = UI.ok;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(illustX + 4, illustTop + 12); ctx.lineTo(illustX + 4, illustTop + 4); ctx.lineTo(illustX + 12, illustTop + 4);
    ctx.moveTo(illustX + illustW - 12, illustTop + illustH - 4);
    ctx.lineTo(illustX + illustW - 4, illustTop + illustH - 4);
    ctx.lineTo(illustX + illustW - 4, illustTop + illustH - 12);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = headingFont('micro', true);
    ctx.fillStyle = 'rgba(98, 216, 255, 0.80)';
    ctx.fillText('DOCK / RESUPPLY', midX, illustTop + illustH - 10);
    ctx.restore();
}

export const HowToPlayScreen = {
    drawHowToPlay(ctx, page) {
        const canvas = this.game.canvas;
        const W = canvas.width;
        const H = canvas.height;
        const cx = W / 2;
        const t = Date.now() * 0.001;
        // パネルの左右。中身の座標はすべてここからの相対で置く（以前は
        // cx ± 400/380/320/220 と 800 幅前提の数値が直書きされていた）
        const panelX = cx - PANEL_W / 2;
        const panelRight = panelX + PANEL_W;
        const textLeft = panelX + TEXT_PAD;

        // タイトル画面・ランキング画面と共通の 2026 年版ディープスペース＋透視ホログリッド背景
        // （内部でホロライン1パスを含むため末尾で二重掛けしない）
        drawTacticalBg(ctx, W, H, '46, 230, 255', t);

        // 2026年版ヘッダ（Orbitron メタリック＋ページ表示）
        drawHowToPlayHeader(ctx, W, cx, panelX, panelRight, page, t);

        if (page === 0) {
            // ---- PAGE 1: MISSION & RULES ----

            // パネルの高さを中身から求め、余った縦幅を等間隔に配る。
            // 以前はパネル間15pxに対して最終パネルの下が108px空いていた。
            const lineH = lineHeight('small');
            const ILLUST_H = 115;
            const ILLUST_W = 140;
            const ITEM_H = 64;
            const objectiveH = panelHeight(lineH * 2);
            const rulesH = panelHeight(Math.max(lineH * 6, ILLUST_H));
            const itemsH = panelHeight(ITEM_H * ITEM_GUIDE.length);
            const areaTop = 80;
            const areaBottom = H - SPACE.xl;
            const gap = Math.floor(
                (areaBottom - areaTop - objectiveH - rulesH - itemsH) / 3,
            );

            const objectiveY = areaTop;
            const rulesY = objectiveY + objectiveH + gap;
            const itemsY = rulesY + rulesH + gap;

            // PANEL 1: OBJECTIVE
            drawPanel(ctx, panelX, objectiveY, PANEL_W, objectiveH, 'MISSION OBJECTIVE', UI.accent);
            let ty = panelContentTop(objectiveY, lineH);
            // 警告行の背後にごく薄いクリムゾン帯を敷いて重要条件を際立たせる
            ctx.fillStyle = 'rgba(255, 61, 94, 0.08)';
            ctx.fillRect(panelX + 20, ty + lineH - Math.round(lineH * 0.65), PANEL_W - 40, lineH);
            ctx.fillStyle = UI.warn;
            ctx.fillRect(panelX + 20, ty + lineH - Math.round(lineH * 0.65), 3, lineH);

            ctx.font = tabularFont('small', true);
            ctx.textAlign = 'center';
            ctx.fillStyle = UI.ink;
            ctx.fillText('DESTROY ENEMY ROBOTS, OBLITERATE THE ENEMY BASE CORE, AND CAPTURE THE FLAG.', cx, ty);
            ctx.font = tabularFont('small');
            ctx.fillStyle = UI.warn;
            ctx.fillText('* GAME OVER IF THE CARRIER LOSES ALL ITS LIVES.', cx, ty + lineH);

            // PANEL 2: BASIC RULES
            drawPanel(ctx, panelX, rulesY, PANEL_W, rulesH, 'BASIC RULES', UI.accent);

            const rules = [
                '1) CONTROL CARRIER WHILE DOCKED.',
                '   DETACH TO CONTROL ATTACKER (CARRIER BECOMES DEFENSELESS).',
                '2) DOCKING ATTACKER WITH CARRIER RESUPPLIES AMMO/FUEL',
                '   AND REPAIRS DAMAGE.',
                '3) IF ATTACKER IS DESTROYED, RESPAWN AT CARRIER.',
                '   IF CARRIER IS DESTROYED, RESPAWN AT START.',
            ];
            const rulesTop = panelContentTop(rulesY, lineH);
            const illustX = panelRight - TEXT_PAD - 20 - ILLUST_W;
            const ruleDividerW = illustX - textLeft - 24;

            // 3つのルール群のあいだに薄い仕切り線＋主行の左にシアンインジケータ
            ctx.font = tabularFont('small');
            ctx.textAlign = 'left';
            rules.forEach((line, i) => {
                const ly = rulesTop + i * lineH;
                const isLead = i % 2 === 0;
                if (isLead) {
                    if (i > 0) {
                        ctx.fillStyle = 'rgba(50, 150, 230, 0.14)';
                        ctx.fillRect(textLeft, ly - Math.round(lineH * 0.72), ruleDividerW, 1);
                    }
                    ctx.fillStyle = UI.ok;
                    ctx.fillRect(textLeft - 10, ly - 9, 3, 10);
                    ctx.fillStyle = UI.ink;
                } else {
                    ctx.fillStyle = UI.dim;
                }
                ctx.fillText(line, textLeft, ly);
            });

            // 右側の2026年版ドッキング・ホログラム図解。パネルの中身の縦幅に対して中央へ置く。
            const illustTop = rulesY + PANEL_HEAD
                + Math.floor((rulesH - PANEL_HEAD - ILLUST_H) / 2);
            drawDockingDiagram2026(ctx, illustX, illustTop, ILLUST_W, ILLUST_H, t);

            // PANEL 3: ITEMS
            drawPanel(ctx, panelX, itemsY, PANEL_W, itemsH, 'ITEMS', UI.accent);

            const items = ITEM_GUIDE;

            if (!this.dummyKits) {
                // 説明用に絵を描き起こさず、実物のアイテムを 2.5倍で描く。
                // 別に描くと、アイテムの見た目を変えたときに解説だけ古くなる
                this.dummyKits = {
                    'missile': new MissileKit(this.game, 0, 0),
                    'overdrive': new OverdriveKit(this.game, 0, 0),
                    'autoaim': new AutoAimUnit(this.game, 0, 0),
                    'repair': new RepairKit(this.game, 0, 0)
                };
            }
            // Animate dummy kits
            Object.values(this.dummyKits).forEach(kit => kit.frameCounter++);

            const itemsTop = itemsY + PANEL_HEAD + PANEL_PAD;
            items.forEach((item, i) => {
                const rowTop = itemsTop + i * ITEM_H;
                const y = rowTop + Math.round(ITEM_H / 2);

                // 行セパレータ＆交互の極薄ハイライト帯
                if (i % 2 === 0) {
                    ctx.fillStyle = 'rgba(46, 230, 255, 0.03)';
                    ctx.fillRect(panelX + 16, rowTop + 2, PANEL_W - 32, ITEM_H - 4);
                }
                if (i > 0) {
                    ctx.fillStyle = 'rgba(50, 150, 230, 0.16)';
                    ctx.fillRect(panelX + 20, rowTop, PANEL_W - 40, 1);
                }

                // アイコン用ホログラムスロット枠（各アイテムのアクセントカラーで淡く発光する 48×48 台座）
                const itemRgb = hexToRgbString(item.color);
                const slotX = textLeft - 4;
                const slotY = y - 24;
                drawFrame(ctx, slotX, slotY, 48, 48, `rgba(${itemRgb}, 0.55)`, {
                    fill: 'rgba(8, 20, 42, 0.88)',
                    radius: 6,
                });
                if (typeof ctx.createRadialGradient === 'function') {
                    const ig = ctx.createRadialGradient(slotX + 24, slotY + 24, 2, slotX + 24, slotY + 24, 22);
                    ig.addColorStop(0, `rgba(${itemRgb}, 0.24)`);
                    ig.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    ctx.fillStyle = ig;
                    ctx.fillRect(slotX + 2, slotY + 2, 44, 44);
                }
                // 左端のミニアクセントバー（アイテムの種別色をカード行と結びつける）
                ctx.fillStyle = item.color;
                ctx.fillRect(panelX + 16, rowTop + 10, 3, ITEM_H - 20);

                // Draw Icon using the actual game entity logic scaled up
                ctx.save();
                const dummy = this.dummyKits[item.type];
                if (dummy) {
                    ctx.translate(textLeft, y - 20);
                    ctx.scale(2.5, 2.5); // 16 * 2.5 = 40
                    dummy.x = 0;
                    dummy.y = 0;
                    dummy.draw(ctx);
                }
                ctx.restore();

                // Text（x = textLeft + 60 のレイアウト契約を厳守。アイテム名は Orbitron、長い説明文は読みやすさ重視）
                ctx.textAlign = 'left';
                ctx.fillStyle = item.color;
                ctx.font = headingFont('body', true);
                ctx.fillText(item.name, textLeft + 60, y - 8);

                ctx.fillStyle = UI.dim;
                ctx.font = tabularFont('small');
                ctx.fillText(item.desc, textLeft + 60, y + 15);
            });

        } else {
            // ---- PAGE 2: CONTROLS ----
            // キー名と説明を並べた表では「手をどこに置くのか」が読めなかったので
            // 図にした（controlsDiagram.js）。設定画面のオーバーレイと同じものを
            // 描くので、2画面で見た目も文言もずれない
            // 16:9 (1366px) では 4:3 時代の 800 幅だと中身が 642px しか使わず、
            // 左右に 315/409px の余白が残って「中央に小さく置かれている」形だった。
            // 幅は1ページ目と共通、図はここだけ 1.5 倍（設定画面のほうは 1.0 のまま）。
            const panelW = PANEL_W;
            const panelH = panelHeight(controlsDiagramHeight(CONTROLS_SCALE));
            const areaTop = 80;
            const areaBottom = H - SPACE.xl;
            const panelY = areaTop + Math.floor(((areaBottom - areaTop) - panelH) / 2);

            drawPanel(ctx, cx - panelW / 2, panelY, panelW, panelH, 'CONTROLS', UI.accent);
            drawControlsDiagram(
                ctx,
                textLeft,
                panelY + PANEL_HEAD + PANEL_PAD,
                panelW - TEXT_PAD * 2,
                CONTROLS_SCALE,
            );
        }

        this._drawStartHint(ctx, 600);
    },
};

// ============================================
// Screen Layout
// ============================================
//
// 画面をまたいで共有するレイアウトの寸法と、ランキング表の列定義。
// もとは ScreenRenderer の static メンバだったが、画面ごとにファイルを
// 分けたときに各ファイルが ScreenRenderer を import し返す（循環参照に
// なる）ので、ただのモジュールとして下ろした。
//
// **座標の根拠はここのコメントに全部残してある。** 実機で見て動かした値なので、
// 動かすときは理由ごと読むこと。

import { SPACE } from '../theme.js';

/**
 * ランキング表の列。x は表の左端からの相対位置。
 *
 * 以前は1本の文字列に padStart/padEnd で桁を詰めて描いていたが、
 * 見出しと中身が最大4文字ずれていた。さらに国旗の絵文字は等幅フォントでも
 * 送り幅が一定にならないため、国旗の有無でそれ以降の列が動いていた。
 * 列ごとに座標と揃えを決めて独立に描けば、絵文字の幅に左右されない。
 */
// 関連する列は寄せ、グループ間だけ空ける（順位＋スコア / 名前＋地域 / 到達＋時間）。
// 等間隔に散らすと、どの値がどの値と対になるのか読み取りにくい。
//
// HoverAttack2026 で見出しに Orbitron（ワイド体）、本文に Azeret Mono（約 12px/字）を
// 採用したことで、旧 632px 幅では MISSION(552) と TIME(632・8字≒96px) が重なっていた。
// 16:9（1366px）の横幅を活かして表幅を 848px（パネル込み 904px）へ広げ、
// すべての列見出し・最大桁データ間に十分な余白を確保する。
export const RANKING_COLUMNS = [
    { key: 'rank', label: 'RANK', x: 48, align: 'right' },
    { key: 'score', label: 'SCORE', x: 176, align: 'right' },
    { key: 'name', label: 'NAME', x: 244, align: 'left' },
    { key: 'flag', label: 'REGION', x: 404, align: 'left' },
    // TRY は「そのランがどう終わったか」の仲間なので MISSION / TIME と並べる。
    // 国旗(404 左揃え・見出し REGION ≒ 480)から十分離れた 564 に置き、
    // MISSION(696)・TIME(848) と十分な余白を保って 3 列のまとまりにする。
    { key: 'tries', label: 'TRY', x: 564, align: 'right' },
    { key: 'mission', label: 'MISSION', x: 696, align: 'right' },
    { key: 'time', label: 'TIME', x: 848, align: 'right' },
];

export const RANKING_TABLE_WIDTH = 848;

/**
 * 常にこの数だけ枠を描き、記録が無い行は空欄で埋める。
 * 記録が少ないと画面下が大きく空いてしまう（3件のとき下に560px、埋まり10%）。
 * 当時のハイスコア表が固定枠だったのに倣うと、見た目が安定し余白も一定になる。
 */
export const RANKING_SLOTS = 20;

/** Wall of Fame の1週ブロック内の列。ランキング表と同じ理由で座標指定にする。 */
export const FAME_COLUMNS = [
    { key: 'rank', x: 28, align: 'right' },
    { key: 'score', x: 142, align: 'right' },
    { key: 'name', x: 176, align: 'left' },
    { key: 'flag', x: 320, align: 'left' },
    // TRY はブロックの右端。Azeret Mono の最大 10 文字名(176+120=296)と
    // 国旗(320 左揃え)の間に余裕を持たせ、国旗の右 396 へ右揃えで置く
    // （2列＋余白で 840px、カード枠込みでも 1024px / 1366px に余裕で収まる）。
    { key: 'tries', x: 396, align: 'right' },
];

export const FAME_BLOCK_WIDTH = 396;

/** パネル見出し帯の高さ（theme.drawPanel と揃える）＋内側の余白。 */
export const PANEL_HEAD = 36;
export const PANEL_PAD = SPACE.md;

/** 中身の高さから必要なパネル高を求める。 */
export function panelHeight(contentH) {
    return PANEL_HEAD + PANEL_PAD * 2 + contentH;
}

/** パネル内で中身を書き始める y（1行目のベースライン）。 */
export function panelContentTop(panelY, lineH) {
    return panelY + PANEL_HEAD + PANEL_PAD + Math.round(lineH * 0.75);
}


/**
 * 面別ランキング画面の縦の座標（1366×768 前提。y はベースライン）。
 *
 * ローカルとグローバルの2段になったので、縦は素直には余っていない。
 * 数え方: 絵の帯が 84+150=234 で終わり、上段の見出し 264 → 列見出し 290 →
 * 5行が 320〜440。下段はその 214px 下（478 → 504 → 534〜654）。
 * 開始ヒントが 748 なので、下段の最終行との間に 94px 残る。
 *
 * tierGap は「上段の最終行(440)から下段の見出し(478)まで 38px 空ける」ところから
 * 決めた。段の切れ目にはこれくらい要る（行送りは 30px なので、それより広く見えないと
 * 段が変わったと読めない）。逆に下段の余裕は 748-654=94px あるので、詰まるとしたら
 * 上ではなく段の間。実機で見て窮屈なら、まずここを動かす。
 */
export const STAGE_SCREEN = {
    sceneTop: 84,
    sceneHeight: 150,
    /** 上段（LOCAL）の段見出しのベースライン */
    tierTop: 264,
    /** 段見出しから次の段見出しまで */
    tierGap: 214,
    /** 段見出しから列見出し（FASTEST TIME / HIGH SCORE）まで */
    headerOffset: 26,
    /** 列見出しから1行目まで、および行送り */
    rowHeight: 30,
    /** 列の中心（画面幅に対する比）と、列の内側の左右の余白 */
    columnCenters: [0.27, 0.73],
    columnHalfWidth: 150,
};

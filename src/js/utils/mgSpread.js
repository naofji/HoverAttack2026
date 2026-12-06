// ============================================
// 自機のマシンガンの反動＆移動ばらつき（単一の置き場）
// ============================================
// - 立ち止まっているとき: 1発目は照準どおり（0）、連射しても PLAYER_MG_SPREAD（ごく狭い幅）に収まる。
// - 動いているとき（歩行・滑走・ホバー／空中）: 移動度合い moveRatio (0..1) に応じて
//   初弾から PLAYER_MG_MOVING_BASE_SPREAD が乗り、連射で PLAYER_MG_MOVING_SPREAD まで大きく広がる。
// 計算を純粋関数に切り出しておくことで node --test から直接検証できる。

import {
    PLAYER_MAX_SPEED,
    PLAYER_MG_SPREAD,
    PLAYER_MG_MOVING_BASE_SPREAD,
    PLAYER_MG_MOVING_SPREAD,
    PLAYER_MG_MOVE_DEADZONE,
    PLAYER_MG_HOVER_MOVE_RATIO,
    PLAYER_MG_RECOIL_RAMP,
    PLAYER_MG_BURST_DELAY,
    PLAYER_MG_RECOIL_RECOVER,
} from './Constants.js';

/**
 * 次の発が連射の何発目か（0 = 1発目）。前の発から間が空いたら 0 に戻る。
 * @param {number} streak これまでに続けて撃った発数（前の発が何発目だったか + 1）
 * @param {number} sinceShot 前の発から経った tick 数
 */
export function nextMgShotIndex(streak, sinceShot) {
    return sinceShot > PLAYER_MG_BURST_DELAY + PLAYER_MG_RECOIL_RECOVER ? 0 : streak;
}

/**
 * 自機の現在の移動度合いを 0（完全静止）〜 1（歩行最高速以上の移動）で返す。
 * 微小な端数速度はデッドゾーンで切り捨て、ホバー中は頂点で vy=0 を跨いでも空中不安定さを保つ。
 * @param {{ vx?: number, vy?: number, hovering?: boolean } | null | undefined} player
 */
export function mgMoveRatio(player) {
    if (!player) return 0;
    const speed = Math.hypot(player.vx || 0, player.vy || 0);
    const span = Math.max(1e-6, PLAYER_MAX_SPEED - PLAYER_MG_MOVE_DEADZONE);
    const linear = speed <= PLAYER_MG_MOVE_DEADZONE
        ? 0
        : Math.min(1, (speed - PLAYER_MG_MOVE_DEADZONE) / span);
    // 低速のちょい動きでは緩やかに立ち上げ、全速移動でしっかり効かせるカーブ
    const speedRatio = Math.pow(linear, 1.4);
    return player.hovering ? Math.max(speedRatio, PLAYER_MG_HOVER_MOVE_RATIO) : speedRatio;
}

/**
 * その発のばらつきの全幅（rad）。角度には (乱数 - 0.5) × この値を足す。
 * - moveRatio = 0（立ち止まり）: 1発目は 0、RAMP 発かけて PLAYER_MG_SPREAD までごく小さく広がる。
 * - moveRatio = 1（全速移動）: 1発目から PLAYER_MG_MOVING_BASE_SPREAD、RAMP 発かけて PLAYER_MG_MOVING_SPREAD まで大きく広がる。
 * @param {number} shotIndex 連射の何発目か（0 = 1発目）
 * @param {number} [moveRatio=0] 移動度合い 0..1（省略時は静止扱い）
 */
export function mgShotSpread(shotIndex, moveRatio = 0) {
    const m = Math.max(0, Math.min(1, moveRatio));
    const ramp = Math.min(1, Math.max(0, shotIndex) / PLAYER_MG_RECOIL_RAMP);
    const base = PLAYER_MG_MOVING_BASE_SPREAD * m;
    const peak = PLAYER_MG_SPREAD + (PLAYER_MG_MOVING_SPREAD - PLAYER_MG_SPREAD) * m;
    return base + (peak - base) * ramp;
}

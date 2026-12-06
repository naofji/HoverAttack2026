import {
    CLEAR_BONUS_PER_ATTACKER_LIFE,
    CLEAR_BONUS_PER_CARRIER_LIFE,
} from './Constants.js';

// Time bonus: proportional to map area, decays per elapsed real second.
// Base is boosted so a fast clear outweighs slow annihilation (high risk / high return).
export const TIME_BONUS_BASE_MULT = 1.5;

export function computeTimeBonus({ totalTiles, elapsedMs, decayPerSec, baseMult = TIME_BONUS_BASE_MULT }) {
    const baseBonus = Math.floor(totalTiles / 100) * 100 * baseMult;
    const seconds = Math.floor(elapsedMs / 1000);
    return Math.max(0, baseBonus - seconds * decayPerSec);
}

/**
 * 7面クリア（全ミッション達成）時の残機ボーナス。
 * アタッカー残機とキャリア残機それぞれの残り数に応じた合計点を返す。
 */
export function computeLifeBonus({
    attackerLives = 0,
    carrierLives = 0,
    perAttacker = CLEAR_BONUS_PER_ATTACKER_LIFE,
    perCarrier = CLEAR_BONUS_PER_CARRIER_LIFE,
} = {}) {
    const a = Math.max(0, Math.floor(attackerLives || 0));
    const c = Math.max(0, Math.floor(carrierLives || 0));
    return a * perAttacker + c * perCarrier;
}

// A single stage's result, finalised at flag capture. score = points earned
// during the stage (kills + flag) plus that stage's time bonus. timeMs is
// rounded to an integer: missionTimer accumulates fractional deltaTimes, and the
// GAS backend rejects non-integer timeMs.
export function buildStageResult({ stage, scoreNow, stageStartScore, targetTimeBonus, timeMs }) {
    const score = Math.max(0, (scoreNow - stageStartScore) + targetTimeBonus);
    return { stage, timeMs: Math.round(timeMs), score };
}

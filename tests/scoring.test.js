import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTimeBonus, TIME_BONUS_BASE_MULT, buildStageResult } from '../src/js/utils/scoring.js';

test('base multiplier is 1.5', () => {
  assert.equal(TIME_BONUS_BASE_MULT, 1.5);
});

test('base bonus scales with map area and multiplier', () => {
  // 20000 tiles => floor(20000/100)*100 = 20000, *1.5 = 30000, 0s elapsed
  const b = computeTimeBonus({ totalTiles: 20000, elapsedMs: 0, decayPerSec: 50, baseMult: 1.5 });
  assert.equal(b, 30000);
});

test('newtype decays 50/sec, normal 40/sec', () => {
  const newtype = computeTimeBonus({ totalTiles: 20000, elapsedMs: 10000, decayPerSec: 50, baseMult: 1.5 });
  const normal  = computeTimeBonus({ totalTiles: 20000, elapsedMs: 10000, decayPerSec: 40, baseMult: 1.5 });
  assert.equal(newtype, 30000 - 10 * 50); // 29500
  assert.equal(normal,  30000 - 10 * 40); // 29600 (normal keeps more)
});

test('never negative', () => {
  const b = computeTimeBonus({ totalTiles: 100, elapsedMs: 999999, decayPerSec: 50, baseMult: 1.5 });
  assert.equal(b, 0);
});

test('buildStageResult = (scoreNow - stageStartScore) + timeBonus', () => {
    const r = buildStageResult({ stage: 3, scoreNow: 18000, stageStartScore: 10000, targetTimeBonus: 2500, timeMs: 42000 });
    assert.deepEqual(r, { stage: 3, timeMs: 42000, score: 8000 + 2500 });
});

test('buildStageResult clamps negative to 0', () => {
    const r = buildStageResult({ stage: 1, scoreNow: 100, stageStartScore: 5000, targetTimeBonus: 0, timeMs: 1000 });
    assert.equal(r.score, 0);
});

test('buildStageResult rounds timeMs to an integer (server requires integer ms)', () => {
    // missionTimer accumulates float deltaTimes, so timeMs arrives fractional.
    const r = buildStageResult({ stage: 2, scoreNow: 8000, stageStartScore: 0, targetTimeBonus: 0, timeMs: 42315.6 });
    assert.equal(Number.isInteger(r.timeMs), true);
    assert.equal(r.timeMs, 42316);
});

// --- 7面クリア残機ボーナス（LIFE BONUS） ---

import { computeLifeBonus } from '../src/js/utils/scoring.js';
import { MissionClear } from '../src/js/systems/MissionClear.js';
import { Game } from '../src/js/main.js';
import { ScreenRenderer } from '../src/js/ui/ScreenRenderer.js';
import { makeFakeCtx } from './helpers/fake-ctx.js';
import {
    STAGE_COUNT,
    CLEAR_BONUS_PER_ATTACKER_LIFE,
    CLEAR_BONUS_PER_CARRIER_LIFE,
} from '../src/js/utils/Constants.js';

test('computeLifeBonus はアタッカー残機とキャリア残機それぞれの単価合計を返す', () => {
    assert.equal(
        computeLifeBonus({ attackerLives: 4, carrierLives: 3 }),
        4 * CLEAR_BONUS_PER_ATTACKER_LIFE + 3 * CLEAR_BONUS_PER_CARRIER_LIFE
    );
    assert.equal(computeLifeBonus({ attackerLives: 0, carrierLives: 0 }), 0);
    assert.equal(computeLifeBonus({ attackerLives: -2, carrierLives: -1 }), 0);
});

test('7面クリア時のみ残機ボーナスが設定され、タイムボーナス→残機ボーナスの順にスコアへ加算される', () => {
    const baseGame = () => Object.assign(Object.create(Game), MissionClear, {
        score: 100000,
        stageStartScore: 80000,
        missionTimer: 60000,
        totalTime: 420000,
        flag: { scoreValue: 5000 },
        player: { lives: 5 },
        carrier: { lives: 4 },
        stageResults: [],
        liveTimeBonus: () => ({ current: 12000, max: 60000 }),
        _wouldStageRankTime: () => false,
        _wouldStageRankScore: () => false,
    });

    // 6面クリア時は残機ボーナスなし
    const s6 = baseGame();
    s6.missionsCompleted = STAGE_COUNT - 2;
    s6._onFlagCaptured();
    assert.equal(s6.gameState, 'mission_clear');
    assert.equal(s6.targetLifeBonus, 0);

    // 7面クリア時は残機ボーナスあり（面別ランキング stageResult には混ぜない）
    const s7 = baseGame();
    s7.missionsCompleted = STAGE_COUNT - 1;
    s7._onFlagCaptured();
    const expectedLifeBonus = 5 * CLEAR_BONUS_PER_ATTACKER_LIFE + 4 * CLEAR_BONUS_PER_CARRIER_LIFE;
    assert.equal(s7.gameState, 'game_clear');
    assert.equal(s7.targetLifeBonus, expectedLifeBonus);
    assert.equal(s7.stageResults[0].score, (105000 - 80000) + 12000,
        '7面単体の面別スコアには残機ボーナスを混ぜないこと');

    // スロット加算を最後まで回すと score にタイムボーナス＋残機ボーナスが加算される
    s7.stateTimer = 999;
    let ticks = 0;
    while (s7._updateTimeBonusSlot(true) && ticks < 500) ticks++;
    assert.equal(s7.slotRunning, false);
    assert.equal(s7.currentTimeBonus, 12000);
    assert.equal(s7.currentLifeBonus, expectedLifeBonus);
    assert.equal(s7.score, 105000 + 12000 + expectedLifeBonus);
    assert.equal(s7.stateTimer, 0, '全ボーナス加算完了時に stateTimer が 0 へリセットされていない');

    // クリア画面に LIFE BONUS・内訳・FINAL SCORE が表示される
    s7.canvas = { width: 1366, height: 768 };
    const ctx = makeFakeCtx();
    new ScreenRenderer(s7).drawGameClear(ctx);
    const texts = ctx.calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]));
    assert.ok(texts.some((t) => t.startsWith('LIFE BONUS:')), `LIFE BONUS が描かれていない: ${texts.join(' | ')}`);
    assert.ok(texts.some((t) => t.includes('ATTACKER x5') && t.includes('CARRIER x4')), '残機内訳が描かれていない');
    assert.ok(texts.some((t) => t.startsWith('FINAL SCORE:')), 'FINAL SCORE が描かれていない');
});

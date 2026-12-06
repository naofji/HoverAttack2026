// マシンガンのばらつき（静止・移動・ホバー・連射反動）に応じてクロスヘアが開閉することを検証するテスト。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Crosshair, crosshairMgSpreadPx } from '../src/js/ui/Crosshair.js';
import { makeFakeCtx } from './helpers/fake-ctx.js';
import {
  PLAYER_MAX_SPEED,
  PLAYER_MG_RECOIL_RAMP,
  PLAYER_MG_BURST_DELAY,
} from '../src/js/utils/Constants.js';

function makeGame(player, { locked = false } = {}) {
  return {
    camera: { x: 0, y: 0 },
    canvas: { width: 1366, height: 768 },
    player,
    autoAimTarget: null,
    autoAimLeadPoint: null,
    input: {
      crosshairLocked: locked,
      lockedWorldX: 400,
      lockedWorldY: 300,
      mouse: { x: 400, y: 300 },
    },
  };
}

/** 照準の中心 (400, 300) から右へ伸びる水平アームの始点・終点 X オフセットを返す */
function rightArmOffsets(calls, mx = 400, my = 300) {
  for (let i = 0; i < calls.length - 1; i++) {
    if (calls[i].name === 'moveTo' && calls[i + 1].name === 'lineTo') {
      const [x0, y0] = calls[i].args;
      const [x1, y1] = calls[i + 1].args;
      if (Math.abs(y0 - my) < 1e-6 && Math.abs(y1 - my) < 1e-6 && x0 > mx && x1 > x0) {
        return { inner: x0 - mx, outer: x1 - mx };
      }
    }
  }
  return null;
}

test('crosshairMgSpreadPx はバズーカ時は 0、MG 時は静止 < 静止連射 < 移動初弾 < 移動連射の順に広がる', () => {
  const missile = crosshairMgSpreadPx({ currentWeapon: 'missile', vx: PLAYER_MAX_SPEED, vy: 0, mgStreak: 5, mgSinceShot: 2 });
  const stillIdle = crosshairMgSpreadPx({ currentWeapon: 'mg', vx: 0, vy: 0, mgStreak: 0, mgSinceShot: Infinity });
  const stillBurst = crosshairMgSpreadPx({ currentWeapon: 'mg', vx: 0, vy: 0, mgStreak: PLAYER_MG_RECOIL_RAMP, mgSinceShot: PLAYER_MG_BURST_DELAY });
  const moveFirst = crosshairMgSpreadPx({ currentWeapon: 'mg', vx: PLAYER_MAX_SPEED, vy: 0, mgStreak: 0, mgSinceShot: Infinity });
  const moveBurst = crosshairMgSpreadPx({ currentWeapon: 'mg', vx: PLAYER_MAX_SPEED, vy: 0, mgStreak: PLAYER_MG_RECOIL_RAMP, mgSinceShot: PLAYER_MG_BURST_DELAY });
  const hoverIdle = crosshairMgSpreadPx({ currentWeapon: 'mg', vx: 0, vy: 0, hovering: true, mgStreak: 0, mgSinceShot: Infinity });

  assert.equal(missile, 0);
  assert.equal(stillIdle, 0);
  assert.ok(stillBurst > 0 && stillBurst <= moveFirst, `静止連射(${stillBurst})は移動初弾(${moveFirst})以下のはず`);
  assert.ok(moveFirst < moveBurst, `移動連射(${moveBurst})は移動初弾(${moveFirst})より大きいはず`);
  assert.ok(moveBurst >= stillBurst * 3, `移動連射(${moveBurst})は静止連射(${stillBurst})より明確に広がるはず`);
  assert.ok(hoverIdle > 0 && hoverIdle < moveBurst, `ホバー中初弾(${hoverIdle})は静止初弾より大きく移動連射より控えめなはず`);
});

test('通常クロスヘアの水平アーム間隔が、立ち止まり時より移動・連射時に大きく外へ開く（arc/setLineDash は使わない）', () => {
  const ctxStill = makeFakeCtx();
  new Crosshair(makeGame({
    currentWeapon: 'mg', vx: 0, vy: 0, hovering: false, mgStreak: 0, mgSinceShot: Infinity,
  })).draw(ctxStill);

  const ctxStillBurst = makeFakeCtx();
  new Crosshair(makeGame({
    currentWeapon: 'mg', vx: 0, vy: 0, hovering: false, mgStreak: PLAYER_MG_RECOIL_RAMP, mgSinceShot: PLAYER_MG_BURST_DELAY,
  })).draw(ctxStillBurst);

  const ctxMoveBurst = makeFakeCtx();
  new Crosshair(makeGame({
    currentWeapon: 'mg', vx: PLAYER_MAX_SPEED, vy: 0, hovering: false, mgStreak: PLAYER_MG_RECOIL_RAMP, mgSinceShot: PLAYER_MG_BURST_DELAY,
  })).draw(ctxMoveBurst);

  const stillArm = rightArmOffsets(ctxStill.calls);
  const stillBurstArm = rightArmOffsets(ctxStillBurst.calls);
  const moveBurstArm = rightArmOffsets(ctxMoveBurst.calls);

  assert.ok(stillArm && stillBurstArm && moveBurstArm, '照準の水平アームが描かれていない');
  assert.equal(stillArm.inner, 3);
  assert.ok(stillBurstArm.inner > stillArm.inner, '静止連射でわずかに広がっていない');
  assert.ok(moveBurstArm.inner > stillBurstArm.inner + 8,
    `移動連射時の照準内径(${moveBurstArm.inner})が静止連射(${stillBurstArm.inner})より十分開いていない`);

  // lead-marker.test.js の契約（リードマーカー以外で arc / setLineDash を呼ばない）を守る
  for (const ctx of [ctxStill, ctxStillBurst, ctxMoveBurst]) {
    assert.equal(ctx.calls.filter((c) => c.name === 'arc').length, 0);
    assert.equal(ctx.calls.filter((c) => c.name === 'setLineDash').length, 0);
  }
});

test('ロックオン照準の外枠コーナーも、MG 移動連射時に外側へ広がる', () => {
  const maxCornerDist = (player) => {
    const ctx = makeFakeCtx();
    new Crosshair(makeGame(player, { locked: true })).draw(ctx);
    return Math.max(...ctx.calls
      .filter((c) => c.name === 'moveTo' || c.name === 'lineTo')
      .map((c) => Math.abs(c.args[0] - 400)));
  };

  const stillR = maxCornerDist({ currentWeapon: 'mg', vx: 0, vy: 0, mgStreak: 0, mgSinceShot: Infinity });
  const moveR = maxCornerDist({ currentWeapon: 'mg', vx: PLAYER_MAX_SPEED, vy: 0, mgStreak: PLAYER_MG_RECOIL_RAMP, mgSinceShot: PLAYER_MG_BURST_DELAY });
  assert.equal(stillR, 15);
  assert.ok(moveR > stillR + 8, `ロック照準の広がりが小さい: still=${stillR}, move=${moveR}`);
});

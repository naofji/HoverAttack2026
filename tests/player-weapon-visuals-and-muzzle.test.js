// バズーカとマシンガンの視覚識別（オレンジライン vs グリーンスコープ）と、
// 描画された銃口先端のワールド座標とミサイル・弾の射出位置が一致することを検証するテスト。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/js/main.js';
import { Player } from '../src/js/entities/Player.js';
import {
  BAZOOKA_MUZZLE_LENGTH, MG_MUZZLE_LENGTH,
  BAZOOKA_ACCENT, MG_ACCENT,
} from '../src/js/entities/player/draw.js';
import { SpawnEffects } from '../src/js/systems/SpawnEffects.js';
import { makeFakeCtx, extractFillRectsWithColor } from './helpers/fake-ctx.js';
import { makeMap, flatFloorRows } from './helpers/enemy-world.js';

/**
 * 記録された Canvas 2D 変換列（translate / scale / rotate）から、
 * 武装ローカル座標 (lx, ly) のワールド座標を復元する。
 * 描画で実際に使った変換そのものを辿るため、定数の突き合わせではなく実絵の座標になる。
 */
function transformWeaponPoint(calls, lx, ly) {
  // 2D アフィン行列 [a, b, c, d, e, f]（Canvas 2D の DOMMatrix と同じ定義）
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const mul = (m1, m2) => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
  let bestTip = null;
  for (const call of calls) {
    if (call.name === 'save') {
      stack.push([...m]);
    } else if (call.name === 'restore') {
      m = stack.pop() || [1, 0, 0, 1, 0, 0];
    } else if (call.name === 'translate') {
      const [tx, ty] = call.args;
      m = mul(m, [1, 0, 0, 1, tx, ty]);
    } else if (call.name === 'scale') {
      const [sx, sy] = call.args;
      m = mul(m, [sx, 0, 0, sy, 0, 0]);
    } else if (call.name === 'rotate') {
      const [rad] = call.args;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      m = mul(m, [cos, sin, -sin, cos, 0, 0]);
    } else if (call.name === 'fillRect') {
      const [rx, ry, rw, rh] = call.args;
      const tipX = rx + rw;
      if (!bestTip || tipX > bestTip.localX) {
        bestTip = {
          localX: tipX,
          localCenterY: ry + rh / 2,
          worldX: m[0] * lx + m[2] * ly + m[4],
          worldY: m[1] * lx + m[3] * ly + m[5],
          actualTipWorldX: m[0] * tipX + m[2] * (ry + rh / 2) + m[4],
          actualTipWorldY: m[1] * tipX + m[3] * (ry + rh / 2) + m[5],
        };
      }
    }
  }
  return bestTip;
}

function makeShootScene(weapon, targetWorld, { autoAimTarget = null, autoAimLeadPoint = null } = {}) {
  const game = Object.assign(Object.create(Game), {
    debugInvincible: false,
    map: makeMap(flatFloorRows()),
    camera: { x: 0, y: 0 },
    particles: [],
    projectiles: [],
    enemies: [],
    enemyBullets: [],
    landmines: [],
    leftClickSuppress: false,
    grenadeWasHeld: false,
    autoAimTarget,
    autoAimLeadPoint,
    input: {
      mouse: { left: true },
      isKeyDown: () => false,
      isRightClickHeld: () => false,
      isRightClickReleased: () => false,
      isLeftClickPressed: () => false,
      getTargetWorld: () => targetWorld,
    },
    ...SpawnEffects,
  });
  const player = new Player(game, 100, 120);
  player.docked = false;
  player.crouching = false;
  player.currentWeapon = weapon;
  player.facingRight = (autoAimTarget || targetWorld).x >= player.x + player.width / 2;
  game.player = player;
  return { game, player };
}

test('バズーカはオレンジ識別ライン・警戒帯を描き、マシンガンの緑は含まない', () => {
  const { player } = makeShootScene('missile', { x: 200, y: 126 });
  const ctx = makeFakeCtx();
  player._drawBazooka(ctx, Math.round(player.x), Math.round(player.y), 0);
  const rects = extractFillRectsWithColor(ctx.calls);
  const colors = rects.map((r) => r.color);

  assert.ok(colors.includes(BAZOOKA_ACCENT.stripe), 'バズーカのオレンジ識別ラインが描かれていない');
  assert.ok(colors.includes(BAZOOKA_ACCENT.muzzleBand), 'バズーカのマズル警戒帯が描かれていない');
  assert.equal(colors.includes(MG_ACCENT.scopeLens), false, 'バズーカにマシンガン用の緑が混ざっている');
  assert.equal(colors.includes(MG_ACCENT.scopeBody), false, 'バズーカにマシンガン用の緑帯が混ざっている');
});

test('マシンガンはグリーンスコープ・緑アクセントを描き、バズーカのオレンジは含まない', () => {
  const { player } = makeShootScene('mg', { x: 200, y: 126 });
  const ctx = makeFakeCtx();
  player._drawMachineGun(ctx, Math.round(player.x), Math.round(player.y), 0);
  const rects = extractFillRectsWithColor(ctx.calls);
  const colors = rects.map((r) => r.color);

  assert.ok(colors.includes(MG_ACCENT.scopeBody), 'マシンガンのグリーンスコープ本体が描かれていない');
  assert.ok(colors.includes(MG_ACCENT.scopeLens), 'マシンガンのグリーンスコープレンズが描かれていない');
  assert.ok(colors.includes(MG_ACCENT.magStripe), 'マシンガンのマガジン緑帯が描かれていない');
  assert.equal(colors.includes(BAZOOKA_ACCENT.stripe), false, 'マシンガンにバズーカ用のオレンジラインが混ざっている');
  assert.equal(colors.includes(BAZOOKA_ACCENT.muzzleBand), false, 'マシンガンにバズーカ用のオレンジ帯が混ざっている');

  // 水平構え時、スコープの緑パーツが自機の頭部・ターレットバイザー（機体ローカル x<=15.2）と重ならないこと
  const pivotX = Math.round(player.x) + player.width / 2 + 2;
  const visorRightWorldX = Math.round(player.x) + 15.2;
  const scopeRects = rects.filter((r) => r.color === MG_ACCENT.scopeBody || r.color === MG_ACCENT.scopeLens);
  assert.ok(scopeRects.length >= 2);
  for (const r of scopeRects) {
    assert.ok(pivotX + r.x > visorRightWorldX,
      `マシンガンのスコープ左端(${pivotX + r.x})がバイザー右端(${visorRightWorldX})に重なっている`);
  }
});

test('バズーカとマシンガンの最先端矩形の中心は y=0、先端 X は定数と厳密に一致する', () => {
  for (const [weapon, drawFn, expectedLen] of [
    ['missile', '_drawBazooka', BAZOOKA_MUZZLE_LENGTH],
    ['mg', '_drawMachineGun', MG_MUZZLE_LENGTH],
  ]) {
    const { player } = makeShootScene(weapon, { x: 220, y: 126 });
    const ctx = makeFakeCtx();
    player[drawFn](ctx, Math.round(player.x), Math.round(player.y), 0);
    const tip = transformWeaponPoint(ctx.calls, expectedLen, 0);
    assert.ok(tip, `${weapon}: 矩形が1つも描かれていない`);
    assert.ok(Math.abs(tip.localX - expectedLen) < 1e-6,
      `${weapon}: 先端 X=${tip.localX} が定数 ${expectedLen} と不一致`);
    assert.ok(Math.abs(tip.localCenterY) < 1e-6,
      `${weapon}: 銃口の中心 Y=${tip.localCenterY} が軸(0)からずれている`);
  }
});

test('ミサイルとマシンガン弾の射出位置が、全方位で描画された銃口先端のワールド座標と一致する', () => {
  const targets = [
    { label: '右水平', x: 240, y: 126 },
    { label: '左水平', x: 20, y: 126 },
    { label: '右上斜め', x: 200, y: 40 },
    { label: '左下斜め', x: 30, y: 210 },
    { label: '真上', x: 110, y: 20 },
  ];

  for (const weapon of ['missile', 'mg']) {
    const drawFn = weapon === 'missile' ? '_drawBazooka' : '_drawMachineGun';
    const muzzleLen = weapon === 'missile' ? BAZOOKA_MUZZLE_LENGTH : MG_MUZZLE_LENGTH;

    for (const target of targets) {
      const { game, player } = makeShootScene(weapon, target);
      const ctx = makeFakeCtx();
      player[drawFn](ctx, Math.round(player.x), Math.round(player.y), 0);
      const tip = transformWeaponPoint(ctx.calls, muzzleLen, 0);

      Game._handleShooting.call(game);
      assert.equal(game.projectiles.length, 1, `${weapon}/${target.label}: 弾が発射されていない`);
      const proj = game.projectiles[0];

      assert.ok(Math.abs(proj.x - tip.actualTipWorldX) < 1e-6,
        `${weapon}/${target.label}: X 不一致 proj=${proj.x} vs tip=${tip.actualTipWorldX}`);
      assert.ok(Math.abs(proj.y - tip.actualTipWorldY) < 1e-6,
        `${weapon}/${target.label}: Y 不一致 proj=${proj.y} vs tip=${tip.actualTipWorldY}`);
    }
  }
});

test('Auto Aim 発動中も、描画される銃口先端が偏差射撃先（autoAimLeadPoint）の射出位置と一致する', () => {
  for (const weapon of ['missile', 'mg']) {
    const drawFn = weapon === 'missile' ? '_drawBazooka' : '_drawMachineGun';
    const muzzleLen = weapon === 'missile' ? BAZOOKA_MUZZLE_LENGTH : MG_MUZZLE_LENGTH;

    // マウスは右下だが、Auto Aim が左上の敵へ偏差ロックしている場面
    const { game, player } = makeShootScene(weapon, { x: 260, y: 200 }, {
      autoAimTarget: { x: 40, y: 70 },
      autoAimLeadPoint: { x: 30, y: 55 },
    });
    const ctx = makeFakeCtx();
    player[drawFn](ctx, Math.round(player.x), Math.round(player.y), 0);
    const tip = transformWeaponPoint(ctx.calls, muzzleLen, 0);

    Game._handleShooting.call(game);
    assert.equal(game.projectiles.length, 1);
    const proj = game.projectiles[0];

    assert.ok(Math.abs(proj.x - tip.actualTipWorldX) < 1e-6,
      `${weapon}(AutoAim): X 不一致 proj=${proj.x} vs tip=${tip.actualTipWorldX}`);
    assert.ok(Math.abs(proj.y - tip.actualTipWorldY) < 1e-6,
      `${weapon}(AutoAim): Y 不一致 proj=${proj.y} vs tip=${tip.actualTipWorldY}`);
  }
});

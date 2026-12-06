// リペアキットは拾った瞬間に自機も少し治す。
// キット自体は手元に残るので、母艦の修理は今までどおり効く。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../src/js/entities/Player.js';
import { RepairKit, REPAIR_KIT_HEAL } from '../src/js/entities/RepairKit.js';
import { makeMap, flatFloorRows } from './helpers/enemy-world.js';
import { PLAYER_MAX_HP, REPAIR_KIT_PLAYER_HEAL } from '../src/js/utils/Constants.js';

function makeGame() {
  return {
    map: makeMap(flatFloorRows()),
    particles: [], projectiles: [], enemies: [], enemyBullets: [], pickups: [],
    camera: { x: 0, y: 0 }, canvas: { width: 1024, height: 768 },
    input: {
      mouse: { x: 0, y: 0, left: false },
      isKeyDown: () => false, isKeyPressed: () => false,
      getTargetWorld: () => ({ x: 0, y: 0 }), crosshairLocked: false,
    },
    spawnExplosion() { }, spawnHeavyDamage() { }, spawnSparks() { },
    spawnDebris() { }, addScore() { }, spawnSmokeScreen() { },
  };
}

function makePlayer(hp) {
  const p = new Player(makeGame(), 100, 100);
  p.hp = hp;
  return p;
}

test('自機の回復量は控えめ（母艦の回復量より小さい）', () => {
  assert.equal(REPAIR_KIT_PLAYER_HEAL, 40);
  assert.ok(REPAIR_KIT_PLAYER_HEAL < REPAIR_KIT_HEAL,
    '自機の回復が母艦以上だと、持ち帰る意味が薄れる');
});

test('リペアキットを拾うと自機が回復する', () => {
  const p = makePlayer(40);
  new RepairKit(p.game, 0, 0).onPickup(p);
  assert.equal(p.hp, 40 + REPAIR_KIT_PLAYER_HEAL);
});

test('回復は最大HPを超えない', () => {
  const p = makePlayer(PLAYER_MAX_HP - 5);
  new RepairKit(p.game, 0, 0).onPickup(p);
  assert.equal(p.hp, PLAYER_MAX_HP);
});

// 自機を治しても、母艦の修理分としてキットは手元に残る
test('拾ったキットは所持数として残る', () => {
  const p = makePlayer(40);
  new RepairKit(p.game, 0, 0).onPickup(p);
  assert.equal(p.repairKits, 1);
});

test('満タンで拾ってもキットは手に入る', () => {
  const p = makePlayer(PLAYER_MAX_HP);
  new RepairKit(p.game, 0, 0).onPickup(p);
  assert.equal(p.hp, PLAYER_MAX_HP);
  assert.equal(p.repairKits, 1);
});

// ------------------------------------------
// Player.heal()
// ------------------------------------------

test('heal は最大HPで頭打ちになる', () => {
  const p = makePlayer(90);
  p.heal(9999);
  assert.equal(p.hp, PLAYER_MAX_HP);
});

test('死んでいる自機は回復しない', () => {
  const p = makePlayer(10);
  p.alive = false;
  p.heal(50);
  assert.equal(p.hp, 10);
});

// ------------------------------------------
// ドッキング時のリペアキット消費（キャリア HP 回復 → キャリア 1UP → 上限5以降はアタッカー 1UP）
// ------------------------------------------

import { CombatActions } from '../src/js/systems/CombatActions.js';
import { Carrier } from '../src/js/entities/Carrier.js';
import { HUD } from '../src/js/ui/HUD.js';
import { makeFakeCtx } from './helpers/fake-ctx.js';
import { audioManager } from '../src/js/audio/AudioManager.js';
import { CARRIER_MAX_HP, CARRIER_MAX_LIVES, EXTRA_LIFE_FLASH_FRAMES } from '../src/js/utils/Constants.js';

function makeDockGame({ carrierHp = CARRIER_MAX_HP, carrierLives = 1, playerLives = 3, repairKits = 1 } = {}) {
  const game = makeGame();
  game.input = {
    ...game.input,
    isKeyPressed: (code) => code === 'KeyS',
  };
  const carrier = new Carrier(game, 100, 100);
  carrier.hp = carrierHp;
  carrier.lives = carrierLives;
  const player = new Player(game, carrier.x + 24, carrier.y - 24);
  player.lives = playerLives;
  player.repairKits = repairKits;
  carrier.canDock = () => true;
  game.carrier = carrier;
  game.player = player;
  Object.assign(game, CombatActions);
  return { game, carrier, player };
}

test('キャリアが満タンかつ残機 5 未満なら、リペアキットでキャリア残機が 1UP し、演出と効果音が鳴る', () => {
  const orig = audioManager.playExtraLife;
  let extraSound = 0;
  audioManager.playExtraLife = () => { extraSound++; };
  try {
    const { game, carrier, player } = makeDockGame({ carrierHp: CARRIER_MAX_HP, carrierLives: 4, playerLives: 3, repairKits: 1 });
    game._handleDocking();
    assert.equal(carrier.lives, 5);
    assert.equal(carrier.lifeUpTimer, EXTRA_LIFE_FLASH_FRAMES, 'キャリアの 1UP タイマーが立っていない');
    assert.equal(player.lives, 3, 'キャリアが 5 未満なのにアタッカーが増えてしまった');
    assert.equal(player.lifeUpTimer, 0, 'アタッカーは 1UP していないのにタイマーが立った');
    assert.equal(extraSound, 1, 'キャリア 1UP 音が鳴っていない');
    assert.equal(player.repairKits, 0);

    // 1UP テキストが機体の上に出て時間とともに昇り、HUD 残機も金色点滅する
    const first = makeFakeCtx();
    carrier.draw(first);
    const yOf = (ctx) => ctx.calls.find((c) => c.name === 'fillText' && c.args[0] === '1UP')?.args[2];
    const y0 = yOf(first);
    assert.ok(y0 !== undefined && y0 < carrier.y, 'キャリアの頭上に 1UP が出ていない');

    carrier.update();
    assert.equal(carrier.lifeUpTimer, EXTRA_LIFE_FLASH_FRAMES - 1, 'update で lifeUpTimer が減らない');
    carrier.lifeUpTimer = EXTRA_LIFE_FLASH_FRAMES / 2;
    const mid = makeFakeCtx();
    carrier.draw(mid);
    assert.ok(yOf(mid) < y0, 'キャリアの 1UP が上へ昇っていない');

    // HUD の CARRIER 残機も金色に点滅する
    const colorAt = (t) => {
      carrier.lifeUpTimer = t;
      const ctx = makeFakeCtx();
      HUD.prototype._drawUnitHpBar.call({}, ctx, carrier, CARRIER_MAX_HP, 'CARRIER', 0, 44);
      const i = ctx.calls.findIndex((c) => c.name === 'fillText' && c.args[0] === String(carrier.lives));
      for (let k = i - 1; k >= 0; k--) if (ctx.calls[k].name === 'set:fillStyle') return ctx.calls[k].args[0];
      return null;
    };
    const seen = new Set();
    for (let t = EXTRA_LIFE_FLASH_FRAMES; t > EXTRA_LIFE_FLASH_FRAMES - 24; t--) seen.add(colorAt(t));
    assert.deepEqual([...seen].sort(), ['#FFE066', '#FFFFFF']);

    // リスポーンで消える
    carrier.respawn();
    assert.equal(carrier.lifeUpTimer, 0);
  } finally {
    audioManager.playExtraLife = orig;
  }
});

test('キャリアとアタッカーが同時に 1UP したときは、1UP 表示が重ならないよう縦にずれる', () => {
  const { game, carrier, player } = makeDockGame({
    carrierHp: CARRIER_MAX_HP, carrierLives: 4, playerLives: 3, repairKits: 2,
  });
  game._handleDocking();
  assert.equal(carrier.lives, 5);
  assert.equal(player.lives, 4);
  const cCtx = makeFakeCtx();
  const pCtx = makeFakeCtx();
  carrier.draw(cCtx);
  player.draw(pCtx);
  const cy = cCtx.calls.find((c) => c.name === 'fillText' && c.args[0] === '1UP')?.args[2];
  const py = pCtx.calls.find((c) => c.name === 'fillText' && c.args[0] === '1UP')?.args[2];
  assert.ok(cy !== undefined && py !== undefined, '両方の 1UP が出ていない');
  assert.notEqual(cy, py, '同時 1UP のテキストが同じ高さに重なっている');
});

test('キャリアが満タンかつ残機が既に 5 機なら、リペアキットでアタッカー残機が 1UP する', () => {
  const orig = audioManager.playExtraLife;
  let extraSound = 0;
  audioManager.playExtraLife = () => { extraSound++; };
  try {
    const { game, carrier, player } = makeDockGame({
      carrierHp: CARRIER_MAX_HP, carrierLives: CARRIER_MAX_LIVES, playerLives: 3, repairKits: 1,
    });
    game._handleDocking();
    assert.equal(carrier.lives, CARRIER_MAX_LIVES, 'キャリア残機が上限 5 を超えた');
    assert.equal(player.lives, 4, 'アタッカー残機が 1UP していない');
    assert.equal(player.lifeUpTimer, EXTRA_LIFE_FLASH_FRAMES, '1UP 表示タイマーが始まっていない');
    assert.equal(extraSound, 1, '1UP 音が鳴っていない');
    assert.equal(player.repairKits, 0);
  } finally {
    audioManager.playExtraLife = orig;
  }
});

test('複数所持してドッキングすると、HP 回復 → キャリア上限5まで 1UP → 余剰はすべてアタッカー 1UP の順で消費される', () => {
  const orig = audioManager.playExtraLife;
  let extraSound = 0;
  audioManager.playExtraLife = () => { extraSound++; };
  try {
    // 1個目: HP 90→120, 2個目: キャリア 4→5, 3〜4個目: アタッカー 3→5
    const { game, carrier, player } = makeDockGame({
      carrierHp: CARRIER_MAX_HP - 30, carrierLives: 4, playerLives: 3, repairKits: 4,
    });
    game._handleDocking();
    assert.equal(carrier.hp, CARRIER_MAX_HP);
    assert.equal(carrier.lives, CARRIER_MAX_LIVES);
    assert.equal(player.lives, 5);
    assert.equal(player.repairKits, 0);
    assert.equal(extraSound, 1, '複数余剰でも 1UP 音はドッキング1回につき1回');
  } finally {
    audioManager.playExtraLife = orig;
  }
});

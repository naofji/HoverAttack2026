import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../src/js/entities/Player.js';
import { makeMap, makeGame } from './helpers/enemy-world.js';
import { TILE_SIZE, CARRIER_WIDTH, CARRIER_HEIGHT } from '../src/js/utils/Constants.js';

const FLOOR_ROW = 20;
const FLOOR_Y = FLOOR_ROW * TILE_SIZE;

function flatRows() {
  const rows = [];
  for (let r = 0; r < FLOOR_ROW; r++) rows.push('.'.repeat(30));
  for (let r = FLOOR_ROW; r < 24; r++) rows.push('#'.repeat(30));
  return rows;
}

function makeInput(heldKeys = []) {
  const set = new Set(heldKeys);
  return {
    keys: {},
    isKeyDown: (code) => set.has(code),
    isKeyPressed: () => false,
    isCharPressed: () => false,
    mouse: { left: false, right: false },
    isLeftClickPressed: () => false,
    isRightClickPressed: () => false,
    rightHoldFrames: 0,
    crosshairLocked: false,
    getMouseWorld: () => ({ x: 9999, y: 0 }),
    getTargetWorld: () => ({ x: 9999, y: 0 }),
  };
}

function makeCarrierWorld(heldKeys = [], carrierVx = 0) {
  const game = makeGame(makeMap(flatRows()));
  game.input = makeInput(heldKeys);
  game.camera = { x: 0, y: 0 };
  game.enemies = [];
  game.carrier = {
    alive: true,
    x: 120,
    y: FLOOR_Y - CARRIER_HEIGHT,
    width: CARRIER_WIDTH,
    height: CARRIER_HEIGHT,
    vx: carrierVx,
    vy: 0,
    platformLeft: 16,
    platformRight: 48,
  };
  const player = new Player(game, 120 + 16, game.carrier.y - 24);
  player.docked = false;
  player.onGround = true;
  player.wasOnGround = true;
  game.player = player;
  return { game, player, carrier: game.carrier };
}

test('キャリアの甲板上で D を押して右へ移動すると walkFrame が進行して歩く', () => {
  const { player } = makeCarrierWorld(['KeyD']);
  const seenFrames = new Set();

  // 甲板幅の中で 18 フレーム右移動（walkTimer は 4 フレームごとに 1 進むため 4 状態すべて通る）
  for (let i = 0; i < 18; i++) {
    player.update();
    assert.equal(player.onGround, true, `frame ${i}: 甲板に接地したままであること`);
    seenFrames.add(player.walkFrame);
  }

  assert.equal(seenFrames.size, 4, `walkFrame が 2 に固定されず 0..3 を循環すること (seen=${[...seenFrames]})`);
});

test('キャリアの甲板上で A を押して左へ移動しても walkFrame が進行して歩く', () => {
  const { player, carrier } = makeCarrierWorld(['KeyA']);
  player.x = carrier.x + carrier.platformRight - 4;
  const seenFrames = new Set();

  for (let i = 0; i < 18; i++) {
    player.update();
    assert.equal(player.onGround, true, `frame ${i}: 甲板に接地したままであること`);
    seenFrames.add(player.walkFrame);
  }

  assert.equal(seenFrames.size, 4, `左歩きでも walkFrame 0..3 を循環すること (seen=${[...seenFrames]})`);
});

test('キャリア上で移動キーを離すと直立（walkFrame=2）に戻る（母艦が動いていても足踏みしない）', () => {
  const { game, player } = makeCarrierWorld(['KeyD'], 1.2);
  for (let i = 0; i < 6; i++) player.update();
  assert.notEqual(player.walkFrame, 2, '歩いている間は walkFrame が進んでいる');

  game.input = makeInput([]);
  player.update();
  assert.equal(player.onGround, true);
  assert.equal(player.walkFrame, 2, '入力を離したら直立に戻る');
});

test('空中からキャリアの甲板へ着地した瞬間は直立（walkFrame=2）にリセットされる', () => {
  const { player, carrier } = makeCarrierWorld([]);
  // 落下移動後（this.y += this.vy 後）に足底が甲板をまたいだ状態
  player.y = carrier.y - player.height + 1;
  player.vy = 3;
  player.onGround = false;
  player.wasOnGround = false;
  player.walkFrame = 0;

  player._landOnCarrier();

  assert.equal(player.onGround, true);
  assert.equal(player.walkFrame, 2);
});

test('敵の頭の上を横移動しても walkFrame が進行して歩く', () => {
  const game = makeGame(makeMap(flatRows()));
  game.input = makeInput(['KeyD']);
  game.camera = { x: 0, y: 0 };
  game.carrier = null;
  const enemy = { alive: true, x: 100, y: FLOOR_Y - 32, width: 80, height: 32, vx: 0 };
  game.enemies = [enemy];

  const player = new Player(game, 108, enemy.y - 24);
  player.docked = false;
  player.onGround = true;
  player.wasOnGround = true;
  game.player = player;

  const seenFrames = new Set();
  for (let i = 0; i < 18; i++) {
    player.update();
    assert.equal(player.onGround, true);
    seenFrames.add(player.walkFrame);
  }

  assert.equal(seenFrames.size, 4, `敵の上でも walkFrame 0..3 を循環すること (seen=${[...seenFrames]})`);
});

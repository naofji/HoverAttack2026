// マシンガン発射が薬莢の排出を実際に呼んでいるか。
// ソース文字列の grep では、呼び出しがあっても到達しない経路を拾えないので
// 本物の _fireMachineGun を、実際の spawnCasing 経路（particles への追加）で確認する。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/js/main.js';
import { Player } from '../src/js/entities/Player.js';
import { CasingParticle } from '../src/js/entities/Particle.js';
import { SpawnEffects } from '../src/js/systems/SpawnEffects.js';
import { makeMap, flatFloorRows } from './helpers/enemy-world.js';

function makeGame() {
  return {
    debugInvincible: false,
    map: makeMap(flatFloorRows()),
    particles: [], projectiles: [], enemies: [], enemyBullets: [],
    landmines: [],
    ...SpawnEffects,
  };
}

test('_fireMachineGun spawns exactly one casing per shot', () => {
  const game = makeGame();
  const p = new Player(game, 100, 100);
  Game._fireMachineGun.call(game, p, 100, 100, 0);
  const casings = game.particles.filter((x) => x instanceof CasingParticle);
  assert.equal(casings.length, 1);
});

import { EnemyAttacker } from '../src/js/entities/EnemyAttacker.js';
import { EnemyTurret } from '../src/js/entities/EnemyTurret.js';
import { EnemyDrone } from '../src/js/entities/EnemyDrone.js';
import { ENEMY_ATTACKER_TYPES } from '../src/js/utils/Constants.js';

const casingsIn = (game) => game.particles.filter((x) => x instanceof CasingParticle);

test('マシンガン持ちの敵アタッカーは発射ごとに薬莢を1個排出する（ミサイル持ちは出さない）', () => {
  const game = makeGame();
  const target = { x: 240, y: 100, width: 16, height: 24, alive: true };

  const mgAttacker = new EnemyAttacker(game, 100, 100, ENEMY_ATTACKER_TYPES.standard);
  mgAttacker.weapon = 'mg';
  mgAttacker._fire(target);
  assert.equal(casingsIn(game).length, 1, 'MG 持ち敵アタッカーから薬莢が出ていない');

  const missileAttacker = new EnemyAttacker(game, 100, 100, ENEMY_ATTACKER_TYPES.standard);
  missileAttacker.weapon = 'missile';
  missileAttacker._fire(target);
  assert.equal(casingsIn(game).length, 1, 'ミサイル持ち敵アタッカーが薬莢を出してしまった');
});

test('機関砲タレットは発射ごとに薬莢を1個排出する（反射ビーム砲は出さない）', () => {
  const game = makeGame();
  const gun = new EnemyTurret(game, 100, 100, false, 'gun');
  gun.currentAngle = 0;
  gun._executeAttack();
  assert.equal(casingsIn(game).length, 1, '機関砲タレットから薬莢が出ていない');

  const beam = new EnemyTurret(game, 100, 100, false, 'beam');
  beam.currentAngle = 0;
  beam._executeAttack();
  assert.equal(casingsIn(game).length, 1, '反射ビーム砲が薬莢を出してしまった');
});

test('ドローンは機関銃射撃時に薬莢を1個排出する（グレネード投下時は出さない）', (t) => {
  const game = makeGame();
  const drone = new EnemyDrone(game, 100, 100);
  drone.targetAngle = 0;

  // Math.random >= grenadeChance → 機関銃射撃
  t.mock.method(Math, 'random', () => 0.99);
  drone._executeAttack();
  assert.equal(casingsIn(game).length, 1, 'ドローンの機関銃射撃から薬莢が出ていない');

  // Math.random < grenadeChance → グレネード投下
  t.mock.method(Math, 'random', () => 0.0);
  drone._executeAttack();
  assert.equal(casingsIn(game).length, 1, 'ドローンのグレネード投下で薬莢が出てしまった');
});

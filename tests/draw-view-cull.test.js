// 画面外の敵と地雷を描かない配線。
//
// 実測(2026-08-16)で、敵は平均 99.6 体いるのに画面内は約11%、`enemies` の描画
// 0.433ms/フレームの9割近くが捨て仕事だった。判定そのものは utils/viewCull.js に
// あってそちらでテストしてある。**ここで見るのは「本当に呼ばれなくなったか」。**
//
// 呼び出しの存在をソース文字列で grep するテストにはしない。到達不能でも通って
// しまい、実際にそれで抜けたバグがある（CLAUDE.md）。Game._drawWorld() を本物の
// まま呼び、各敵の draw() が呼ばれた／呼ばれなかったを数える。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFakeCtx } from './helpers/fake-ctx.js';
import { Game } from '../src/js/main.js';

/** draw() が呼ばれた回数を数えるだけの敵もどき。x,y は左上基準 */
function stubEnemy(name, x, y) {
    return {
        name, x, y, width: 32, height: 32, alive: true,
        drawCount: 0,
        draw() { this.drawCount++; },
    };
}

/** _drawWorld() が触るものだけを埋めた最小の game。描画以外はすべて空 */
function makeWorld({ enemies = [], landmines = [], barriers = [], enemyBullets = [], base = null } = {}) {
    const noop = () => {};
    return {
        gameState: 'playing',
        simAlpha: 1,
        canvas: { width: 1024, height: 768 },
        camera: { x: 1000, y: 500, renderX: () => 1000, renderY: () => 500 },
        map: { backdrop: null, draw: noop },
        // Game.env は Task 8 で追加された環境（霧・雪・地底湖）。この画面は
        // 画面外カリングだけを見るのでスタブでよい。
        env: { update: noop, drawBehindTerrain: noop, drawOverWorld: noop, drawOverlay: noop },
        carrier: null,
        player: null,
        base,
        flag: null,
        grenadeTrajectory: null,
        enemies,
        landmines,
        barriers,
        electricFloors: [], storageTowers: [],
        projectiles: [], particles: [], pickups: [],
        enemyBullets, smokeScreens: [],
        _applyRenderInterpolation: noop,
        _restoreRenderInterpolation: noop,
        _drawHpBarIfDamaged: noop,
        _drawGrenadeTrajectory: noop,
    };
}

test('画面内の敵は描かれ、遠く離れた敵は描かれない', () => {
    // カメラは 1000,500 〜 2024,1268
    const inside = stubEnemy('inside', 1500, 880);
    const farRight = stubEnemy('farRight', 4000, 880);
    const farBelow = stubEnemy('farBelow', 1500, 3000);
    const world = makeWorld({ enemies: [inside, farRight, farBelow] });

    Game._drawWorld.call(world, makeFakeCtx());

    assert.equal(inside.drawCount, 1);
    assert.equal(farRight.drawCount, 0);
    assert.equal(farBelow.drawCount, 0);
});

test('画面の縁をまたぐ敵は描く（半分だけ切れて消えるのを防ぐ）', () => {
    // 中心が右端 2024 の少し外。機体の半径 16 ＋ margin で掛かる
    const straddling = stubEnemy('straddling', 2020, 880);
    const world = makeWorld({ enemies: [straddling] });

    Game._drawWorld.call(world, makeFakeCtx());

    assert.equal(straddling.drawCount, 1);
});

test('画面のすぐ外にいる敵も margin のぶんは描く（脚や炎がはみ出すため）', () => {
    // 機体の矩形は完全に画面外だが、脚・スラスター炎・HPバーは矩形の外へ出る。
    // ここを切り詰めると縁で部品がちらつく
    const justOutside = stubEnemy('justOutside', 2060, 880);
    const world = makeWorld({ enemies: [justOutside] });

    Game._drawWorld.call(world, makeFakeCtx());

    assert.equal(justOutside.drawCount, 1);
});

test('敵基地は当たり判定より遥かに大きく描くので、その広がりぶん手前から描く', () => {
    // EnemyBase の width/height は 24x32（半径16）しかないが、
    // 緊急防衛のパルスは中心から半径 120px まで広がり（EnemyBase.js の
    // `20 + progress * 100`）、シールドも半径45で回っている。
    // margin を機体の矩形基準だけで決めると、**パルスが縁でポップする**。
    //
    // パルスの左端が画面の右端 2024 にちょうど触る位置に基地を置く。
    // 中心 = 2024 + 120 = 2144、左上 = 2144 - 12
    const base = stubEnemy('base', 2144 - 12, 880);
    base.width = 24;
    base.height = 32;
    const world = makeWorld({ enemies: [base] });

    Game._drawWorld.call(world, makeFakeCtx());

    assert.equal(base.drawCount, 1);
});

test('地雷も同じ判定で間引く', () => {
    const inside = stubEnemy('mineIn', 1500, 880);
    const outside = stubEnemy('mineOut', 4000, 880);
    const world = makeWorld({ landmines: [inside, outside] });

    Game._drawWorld.call(world, makeFakeCtx());

    assert.equal(inside.drawCount, 1);
    assert.equal(outside.drawCount, 0);
});

test('画面外の敵は HP バーも描かない', () => {
    // 敵の draw を飛ばしても HP バーだけ残れば、何も無い場所にバーが浮く
    const outside = stubEnemy('outside', 4000, 880);
    const world = makeWorld({ enemies: [outside] });
    const hpBarFor = [];
    world._drawHpBarIfDamaged = (ctx, e) => { if (e) hpBarFor.push(e.name); };

    Game._drawWorld.call(world, makeFakeCtx());

    assert.deepEqual(hpBarFor, []);
});

test('敵基地（isBase）にはダメージバーを出さず、ほかの敵には出す', () => {
    // 敵基地には吹き出しのバーを出さない（a96e7e2 からの決まり）。以前は constructor.name === 'EnemyBase' で
    // 見分けていたのを isBase フラグにした（2026-11-26）。外しても落ちるテストが無かったのでここで縛る
    const base = Object.assign(stubEnemy('base', 1500, 880), { isBase: true });
    const tank = stubEnemy('tank', 1600, 880);
    const world = makeWorld({ enemies: [base, tank] });
    const hpBarFor = [];
    world._drawHpBarIfDamaged = (ctx, e) => { if (e) hpBarFor.push(e.name); };

    Game._drawWorld.call(world, makeFakeCtx());

    assert.deepEqual(hpBarFor, ['tank']);
});

test('バリアのユニットにもダメージバーが出る（他の敵と同じ扱い）', async () => {
    // 壊せる的だと分からないと撃ってもらえない（実機の指摘）。
    // 画面内のバリアについて、上下2基ぶんが _drawHpBarIfDamaged へ渡ること
    const { FortressBarrier } = await import('../src/js/entities/FortressBarrier.js');
    const game = { particles: [], projectiles: [], enemyBullets: [], enemies: [] };
    // カメラは (1000,500) 中心。そこに掛かる位置へ置く
    const barrier = new FortressBarrier(game, { c: 62, top: 30, bottom: 34 });
    const world = makeWorld({ barriers: [barrier] });
    const passed = [];
    // 自機と母艦（この偽ワールドでは null）も同じ関数を通るので除く
    world._drawHpBarIfDamaged = (ctx, e) => { if (e) passed.push(e); };

    Game._drawWorld.call(world, makeFakeCtx());

    assert.deepEqual(passed, [barrier.units.top, barrier.units.bottom],
        'ユニット2基がダメージバーの経路へ渡っていない');
});

test('画面外のバリアはユニットのダメージバーも描かない', async () => {
    const { FortressBarrier } = await import('../src/js/entities/FortressBarrier.js');
    const game = { particles: [], projectiles: [], enemyBullets: [], enemies: [] };
    const far = new FortressBarrier(game, { c: 400, top: 200, bottom: 204 });
    const world = makeWorld({ barriers: [far] });
    const passed = [];
    // 自機と母艦（この偽ワールドでは null）も同じ関数を通るので除く
    world._drawHpBarIfDamaged = (ctx, e) => { if (e) passed.push(e); };

    Game._drawWorld.call(world, makeFakeCtx());

    assert.deepEqual(passed, []);
});

test('敵基地が画面外にあっても、巡航ミサイルの発射予告ルート（drawWarningPath）は必ず描かれる', () => {
    let warningDrawn = 0;
    const farBase = {
        ...stubEnemy('base', 4200, 2200),
        isBase: true,
        cruiseWarning: true,
        preLaunchPath: [{ x: 3000, y: 1500 }, { x: 1500, y: 880 }],
        drawWarningPath() { warningDrawn++; },
    };
    const world = makeWorld({ enemies: [farBase], base: farBase });

    Game._drawWorld.call(world, makeFakeCtx());

    assert.equal(farBase.drawCount, 0, '画面外の基地本体はカリングされたままであること');
    assert.equal(warningDrawn, 1, '基地が画面外でも巡航ミサイル予告ルートは描画されること');
});

test('巡航ミサイル本体が画面外にあっても、軌道表示のためカリングしない', () => {
    const farMissile = {
        x: 4200, y: 2200, width: 24, height: 16, alive: true, isCruiseMissile: true,
        drawCount: 0,
        draw() { this.drawCount++; },
    };
    const world = makeWorld({ enemyBullets: [farMissile] });

    Game._drawWorld.call(world, makeFakeCtx());

    assert.equal(farMissile.drawCount, 1, '画面外の巡航ミサイルがカリングされて軌道が消えている');
});

test('BaseDraw.drawWarningPath は予告中に点線ルート・ロックオンリングを描き、予告外では描かない', async () => {
    const { BaseDraw } = await import('../src/js/entities/base/draw.js');
    const base = {
        x: 4000, y: 2000, width: 24, height: 32, alive: true,
        cruiseWarning: true,
        cruiseMissileTimer: 120,
        preLaunchPath: [{ x: 2600, y: 1400 }, { x: 1500, y: 880 }],
    };

    const ctxOn = makeFakeCtx();
    BaseDraw.drawWarningPath.call(base, ctxOn);
    assert.ok(ctxOn.calls.some((c) => c.name === 'setLineDash' && c.args[0].length > 0), '点線スタイルが設定されていない');
    assert.ok(ctxOn.calls.filter((c) => c.name === 'stroke').length >= 4, 'ルート線・シェブロン・照準リングが描かれていない');
    assert.ok(ctxOn.calls.some((c) => c.name === 'arc'), '標的ロックオンリングが描かれていない');

    base.cruiseWarning = false;
    const ctxOff = makeFakeCtx();
    BaseDraw.drawWarningPath.call(base, ctxOff);
    assert.equal(ctxOff.calls.length, 0, '予告外なのに描画されている');
});

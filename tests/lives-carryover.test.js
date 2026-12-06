// ステージクリア後の次面進行および途中セーブ再開での残機持ち越し。
//
// - nextMission(): 自機・母艦の残機をそのまま次面へ持ち越す
// - restart(): 初期残機（自機3・母艦1）へリセットする
// - resetLevel(false) 単体（面セレクト等）: 前ランの残機（0など）を引きずらず初期残機で始める
// - saveHere() + continueFromSave(): セーブ時点の残機を保存・復元する
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/js/main.js';
import { GameStateManager } from '../src/js/systems/GameStateManager.js';
import { SaveManager } from '../src/js/systems/SaveManager.js';
import { PLAYER_INITIAL_LIVES, CARRIER_INITIAL_LIVES } from '../src/js/utils/Constants.js';

function withFakeDoc(fn) {
    const prev = globalThis.document;
    const noopCtx = new Proxy({}, { get: () => () => ({ addColorStop: () => {} }) });
    globalThis.document = {
        createElement: () => ({ width: 0, height: 0, getContext: () => noopCtx }),
    };
    try {
        return fn();
    } finally {
        globalThis.document = prev;
    }
}

function fakeStorage() {
    const data = {};
    return {
        data,
        getItem: (k) => (k in data ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
    };
}

function makeResettableGame(over = {}) {
    const noop = () => {};
    return {
        weekSeed: 42,
        week: { weekId: '2026-W50', seed: 42 },
        mode: 'normal',
        gameSpeed: 0.8,
        score: 25000,
        totalTime: 120000,
        missionsCompleted: 1,
        stageResults: [],
        runTries: 1,
        stageSelectRun: false,
        debugStartMission: null,
        canvas: { width: 1366, height: 768 },
        camera: { x: 0, y: 0, follow: noop, snapToTarget: noop },
        spawnManager: {
            findSpawnPosition: () => ({ x: 96, y: 128 }),
            spawnLandmines: noop,
            spawnStorageTowers: noop,
            spawnOrbs: noop,
            spawnBarriers: noop,
            spawnElectricFloors: noop,
            spawnEnemies: noop,
        },
        player: { lives: 6 },
        carrier: { lives: 4 },
        ...over,
    };
}

test('nextMission() は自機とキャリアの残機を次面へ持ち越す', () => {
    withFakeDoc(() => {
        const game = makeResettableGame({ player: { lives: 6 }, carrier: { lives: 4 } });
        new GameStateManager(game).nextMission();
        assert.equal(game.player.lives, 6, '自機の残機が持ち越されていない');
        assert.equal(game.carrier.lives, 4, 'キャリアの残機が持ち越されていない');
    });
});

test('nextMission() は減った残機もそのまま持ち越す（リセットで増えない）', () => {
    withFakeDoc(() => {
        const game = makeResettableGame({ player: { lives: 1 }, carrier: { lives: 1 } });
        new GameStateManager(game).nextMission();
        assert.equal(game.player.lives, 1);
        assert.equal(game.carrier.lives, 1);
    });
});

test('restart() は自機とキャリアの残機を初期値へ戻す', () => {
    withFakeDoc(() => {
        const game = makeResettableGame({ player: { lives: 7 }, carrier: { lives: 5 } });
        new GameStateManager(game).restart();
        assert.equal(game.player.lives, PLAYER_INITIAL_LIVES);
        assert.equal(game.carrier.lives, CARRIER_INITIAL_LIVES);
    });
});

test('面セレクト用の resetLevel(false) は前回ゲームオーバーの残機 0 を引きずらず初期値にする', () => {
    withFakeDoc(() => {
        const game = makeResettableGame({ player: { lives: 0 }, carrier: { lives: 0 } });
        new GameStateManager(game).resetLevel(false);
        assert.equal(game.player.lives, PLAYER_INITIAL_LIVES);
        assert.equal(game.carrier.lives, CARRIER_INITIAL_LIVES);
    });
});

test('途中セーブ（saveHere）とコンティニュー（continueFromSave）で残機が保存・復元される', () => {
    withFakeDoc(() => {
        const storage = fakeStorage();
        const game = Object.assign(Object.create(Game), makeResettableGame({
            missionsCompleted: 3,
            score: 30000,
            player: { lives: 5 },
            carrier: { lives: 4 },
        }));
        game._restoreFullscreen = () => {};
        game.stateManager = new GameStateManager(game);
        game.saveManager = new SaveManager(game, storage);

        assert.equal(game.saveManager.saveHere(), true);
        assert.equal(game.saveManager.save.playerLives, 5);
        assert.equal(game.saveManager.save.carrierLives, 4);

        // その後ゲームオーバーで残機が 0 になってからコンティニュー
        game.player = { lives: 0 };
        game.carrier = { lives: 0 };
        game.continueFromSave();

        assert.equal(game.player.lives, 5, 'セーブ時の自機残機が復元されていない');
        assert.equal(game.carrier.lives, 4, 'セーブ時のキャリア残機が復元されていない');
    });
});

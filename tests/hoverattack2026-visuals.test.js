import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LightingPass } from '../src/js/world/LightingPass.js';
import { PostFX } from '../src/js/ui/PostFX.js';
import { ScreenRenderer } from '../src/js/ui/ScreenRenderer.js';
import {
    SETTINGS_STORAGE_KEY, BGM_VOLUME_STORAGE_KEY, LEADERBOARD_URL,
} from '../src/js/utils/Constants.js';
import { PROGRESS_STORAGE_KEY } from '../src/js/utils/saveData.js';
import { makeFakeCtx } from './helpers/fake-ctx.js';

test('HoverAttack2026: ストレージキーとランキング URL が現行 HoverAttack と分離されている', () => {
    assert.ok(SETTINGS_STORAGE_KEY.startsWith('hoverattack2026'), SETTINGS_STORAGE_KEY);
    assert.ok(BGM_VOLUME_STORAGE_KEY.startsWith('hoverattack2026'), BGM_VOLUME_STORAGE_KEY);
    assert.ok(PROGRESS_STORAGE_KEY.startsWith('hoverattack2026'), PROGRESS_STORAGE_KEY);
    // 現行 Leaderboard.gsheet のデプロイ URL を誤って使っていないこと
    assert.equal(LEADERBOARD_URL.includes('AKfycbyVQ4loEQENSOV3f6zv4lZ-_Z4HxDT3xDh4IJjQiW1INdtTt6qOaLsN5FdJTI7FjWHD'), false);
});

test('HoverAttack2026: タイトル画面に HOVER ATTACK と 2026 ロゴが描かれる', () => {
    const ctx = makeFakeCtx();
    const renderer = new ScreenRenderer({
        canvas: { width: 1366, height: 768 },
        mode: 'normal',
        titleMenuItems: () => ['start'],
        selectedTitleItem: () => 'start',
    });
    renderer.drawTitleScreen(ctx);
    const texts = ctx.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
    assert.ok(texts.includes('HOVER ATTACK'), 'メインロゴ HOVER ATTACK が無い');
    assert.ok(texts.includes('2026'), '2026 エンブレムが無い');
});

test('HoverAttack2026: LightingPass が全 backdrop と発光体で安全に描画し save/restore が揃う', () => {
    const lp = new LightingPass();
    for (const kind of ['cave', 'wet', 'snow', 'fog', 'machine']) {
        const ctx = makeFakeCtx();
        lp.drawAtmosphere(ctx, 120, 40, 1366, 768, kind, 1000);
        const saves = ctx.calls.filter((c) => c.name === 'save').length;
        const restores = ctx.calls.filter((c) => c.name === 'restore').length;
        assert.equal(saves, restores, `${kind}: save/restore 不一致`);
        assert.ok(ctx.calls.length > 10, `${kind}: 大気描画が空`);
    }

    const ctx = makeFakeCtx();
    lp.drawBloom(ctx, {
        camera: { x: 0, y: 0 },
        canvas: { width: 1366, height: 768 },
        player: { alive: true, x: 100, y: 100, width: 20, height: 24, hovering: true, overdriveActive: true },
        carrier: { alive: true, x: 200, y: 120, width: 64, height: 32 },
        projectiles: [{ alive: true, x: 150, y: 110, isPlayerOwned: true }],
        enemyBullets: [
            { alive: true, x: 300, y: 120, isBaseLaser: true },
            { alive: true, x: 320, y: 130, isReflectBeam: true },
            { alive: true, x: 340, y: 140, isCruiseMissile: true },
        ],
        enemies: [{ alive: true, x: 400, y: 150, width: 40, height: 40, isBase: true, laserCharging: true }],
        pickups: [{ alive: true, x: 180, y: 150, width: 16, height: 16 }],
        orbs: [{ x: 240, y: 160, width: 24, height: 24 }],
        barriers: [{ active: true, fieldRect: { x: 260, y: 80, width: 8, height: 96 } }],
        electricFloors: [{ active: true, rect: { x: 280, y: 180, width: 48, height: 8 } }],
        landmines: [{ alive: true, x: 160, y: 180, width: 12, height: 12 }],
        flag: { alive: true, x: 500, y: 200 },
        particles: [{ alive: true, x: 150, y: 150, maxSize: 24, lifetime: 8, maxLifetime: 15 }],
        map: { town: { fire: { sources: [{ x: 220, y: 160 }] } } },
    }, 2000);
    const saves = ctx.calls.filter((c) => c.name === 'save').length;
    const restores = ctx.calls.filter((c) => c.name === 'restore').length;
    assert.equal(saves, restores);
    assert.ok(ctx.calls.length > 20);
});

test('HoverAttack2026: PostFX は被弾時の HP 減少を検知してエッジフラッシュを出し時間経過で減衰する', () => {
    const fx = new PostFX();
    const game = {
        canvas: { width: 1366, height: 768 },
        player: { alive: true, hp: 100, overdriveActive: false },
        map: { backdrop: { backdrop: 'machine' } },
    };
    const ctx1 = makeFakeCtx();
    fx.draw(ctx1, game, 1000);
    assert.equal(fx._damageFlash, 0);

    // 被弾
    game.player.hp = 70;
    const ctx2 = makeFakeCtx();
    fx.draw(ctx2, game, 1016);
    assert.ok(fx._damageFlash > 0.3, '被弾フラッシュが発火していない');

    const prev = fx._damageFlash;
    fx.draw(makeFakeCtx(), game, 1032);
    assert.ok(fx._damageFlash < prev, '被弾フラッシュが減衰していない');
});

test('HoverAttack2026: 自機ロボット HA-26 はボトムズAT風ドーム頭・3連ターレットレンズ・球形肩アーマーで描画される', async () => {
    const { Player } = await import('../src/js/entities/Player.js');
    const game = {
        map: { isSolidAtPixel: () => false, pixelToTile: () => ({ r: 0, c: 0 }) },
        camera: { x: 0, y: 0 },
        canvas: { width: 1366, height: 768 },
        input: null,
        particles: [],
    };
    const player = new Player(game, 100, 100);
    player.docked = false;
    player.invincibleTimer = 0;
    player.hovering = true;

    const ctx = makeFakeCtx();
    player.draw(ctx);
    const polyFills = ctx.calls.filter((c) => c.name === 'fill').length;
    const arcs = ctx.calls.filter((c) => c.name === 'arc').length;
    const grads = ctx.calls.filter(
        (c) => c.name === 'set:fillStyle' && typeof c.args[0] === 'object' && c.args[0] !== null && c.args[0].type === 'linearGradient',
    ).length;
    assert.ok(polyFills >= 10, `AT造形パーツ描画が少なすぎる: ${polyFills}`);
    assert.ok(arcs >= 6, `ドーム頭・3連ターレットレンズ・球形肩・ホイールの円弧が少なすぎる: ${arcs}`);
    assert.ok(grads >= 4, `ミリタリーグラデーションが少なすぎる: ${grads}`);
});

test('HoverAttack2026: 全敵ロボ・母艦・基地が 2026 年版多面体造形で安全に描画される', async () => {
    const { Carrier } = await import('../src/js/entities/Carrier.js');
    const { EnemyTank } = await import('../src/js/entities/EnemyTank.js');
    const { EnemyDrone } = await import('../src/js/entities/EnemyDrone.js');
    const { EnemyBase } = await import('../src/js/entities/EnemyBase.js');
    const { makeMap, makeGame, makeAttacker, flatFloorRows } = await import('./helpers/enemy-world.js');

    const game = makeGame(makeMap(flatFloorRows()));
    game.missionsCompleted = 0;
    const entities = [
        new Carrier(game, 40, 20),
        new EnemyTank(game, 80, 20),
        new EnemyDrone(game, 120, 20),
        new EnemyBase(game, 160, 20),
        makeAttacker(game, 200, 16, 'standard'),
        makeAttacker(game, 230, 16, 'heavy'),
        makeAttacker(game, 260, 16, 'rival'),
        makeAttacker(game, 290, 16, 'artillery'),
    ];
    for (const e of entities) {
        const ctx = makeFakeCtx();
        e.draw(ctx);
        const fills = ctx.calls.filter((c) => c.name === 'fill').length;
        assert.ok(fills >= 1, `${e.constructor.name}: 多面体またはグラデ塗りが出力されていない`);
    }
});

test('HoverAttack2026: 地雷・爆発・火花・誘導弾・巡航ミサイル・グレネード・水しぶきが2026年表現で描画される', async () => {
    const { Landmine } = await import('../src/js/entities/Landmine.js');
    const { FlashParticle, Particle } = await import('../src/js/entities/Particle.js');
    const { SplashParticle, WaterMistParticle } = await import('../src/js/entities/particles/terrainFx.js');
    const { EnemyHomingMissile } = await import('../src/js/entities/EnemyHomingMissile.js');
    const { EnemyCruiseMissile } = await import('../src/js/entities/EnemyCruiseMissile.js');
    const { Grenade } = await import('../src/js/entities/Grenade.js');

    const mine = new Landmine({}, 10, 20);
    mine.blinkTimer = 1;
    const mCtx = makeFakeCtx();
    mine.draw(mCtx);
    assert.ok(mCtx.calls.some((c) => c.name === 'arc'), '地雷のLED/感知弧が無い');

    const flash = new FlashParticle(50, 50, 28, 20);
    const fCtx = makeFakeCtx();
    flash.draw(fCtx);
    assert.ok(fCtx.calls.filter((c) => c.name === 'stroke').length >= 2, '爆発の十字フレア＆衝撃波リングが無い');

    const spark = new Particle(50, 50, 3.0, -2.0, '#FFD700', 2, 12);
    const sCtx = makeFakeCtx();
    spark.draw(sCtx);
    assert.ok(sCtx.calls.filter((c) => c.name === 'stroke').length >= 2, '高速火花の2重発光尾が無い');

    const splash = new SplashParticle(10, 10, 1.5, -2.5);
    const spCtx = makeFakeCtx();
    splash.draw(spCtx);
    assert.ok(spCtx.calls.some((c) => c.name === 'stroke'), '水しぶきの伸び尾が無い');

    const mist = new WaterMistParticle(null, 10, 10, 0.5, -0.5);
    const wmCtx = makeFakeCtx();
    mist.draw(wmCtx);
    assert.ok(wmCtx.calls.length > 0);

    for (const proj of [
        new EnemyHomingMissile({}, 20, 20, 0),
        new EnemyCruiseMissile({}, 20, 20, null),
        new Grenade({}, 20, 20, 0),
    ]) {
        const pCtx = makeFakeCtx();
        proj.draw(pCtx);
        assert.ok(pCtx.calls.some((c) => c.name === 'fill'), `${proj.constructor.name}: 描画が空`);
    }
});

test('HoverAttack2026: タレット・要塞バリア・電流床・格納塔・フラッグ・通常弾・反射ビーム・アイテムが2026年表現で描画される', async () => {
    const { EnemyTurret } = await import('../src/js/entities/EnemyTurret.js');
    const { FortressBarrier } = await import('../src/js/entities/FortressBarrier.js');
    const { ElectricFloor, ELECTRIC_PHASE } = await import('../src/js/entities/ElectricFloor.js');
    const { StorageTower } = await import('../src/js/entities/StorageTower.js');
    const { Flag } = await import('../src/js/entities/Flag.js');
    const { PlayerBullet } = await import('../src/js/entities/PlayerBullet.js');
    const { ReflectBeam } = await import('../src/js/entities/ReflectBeam.js');
    const { RepairKit } = await import('../src/js/entities/RepairKit.js');

    const fakeGame = {
        map: { isSolidAtPixel: () => false, isSolidPoint: () => false, slopeHitAlong: () => null, popOutOfRock: () => null, width: 500, height: 500 },
        enemies: [], enemyBullets: [], particles: [], projectiles: [], missionsCompleted: 6,
    };

    // タレット（gun / beam 両型）
    for (const type of ['gun', 'beam']) {
        const t = new EnemyTurret(fakeGame, 32, 40, false, type);
        const tCtx = makeFakeCtx();
        t.draw(tCtx);
        const fills = tCtx.calls.filter((c) => c.name === 'fill').length;
        assert.ok(fills >= 10, `EnemyTurret(${type}): 2026年版装甲・砲身ディテールが不足 (${fills})`);
    }

    // 要塞バリア
    const barrier = new FortressBarrier(fakeGame, { c: 10, top: 4, bottom: 8 });
    const bCtx = makeFakeCtx();
    barrier.draw(bCtx);
    assert.ok(bCtx.calls.some((c) => c.name === 'createRadialGradient'), 'バリアの接合部プラズマ放電が無い');
    assert.ok(bCtx.calls.filter((c) => c.name === 'fill').length >= 6, 'バリアの光幕・走査ノードが不足');

    // 電流床（放電状態）
    const floor = new ElectricFloor({ map: null }, { r: 20, c0: 10, c1: 11 });
    while (floor.phase !== ELECTRIC_PHASE.ACTIVE) floor.timer++;
    const eCtx = makeFakeCtx();
    floor.draw(eCtx);
    assert.ok(eCtx.calls.some((c) => c.name === 'stroke'), '電流床のプラズマ放電ベクターが無い');

    // 格納塔
    const tower = new StorageTower(fakeGame, { x: 100, y: 120, kind: 'repair' });
    const stCtx = makeFakeCtx();
    tower.draw(stCtx);
    assert.ok(stCtx.calls.some((c) => c.name === 'fill'), '格納塔の立体グラデーションが無い');

    // フラッグ
    const flag = new Flag(fakeGame, 100, 100);
    const flCtx = makeFakeCtx();
    flag.draw(flCtx);
    assert.ok(flCtx.calls.some((c) => c.name === 'quadraticCurveTo'), 'フラッグのベジェ波打ち描画が無い');

    // 曳光弾
    const bullet = new PlayerBullet(fakeGame, 50, 50, 0);
    const blCtx = makeFakeCtx();
    bullet.draw(blCtx);
    assert.ok(blCtx.calls.some((c) => c.name === 'stroke'), '曳光弾のトレーサー尾が無い');

    // 反射ビーム
    const beam = new ReflectBeam(fakeGame, 40, 40, 0);
    beam.update();
    const rbCtx = makeFakeCtx();
    beam.draw(rbCtx);
    assert.ok(rbCtx.calls.some((c) => c.name === 'createRadialGradient'), '反射ビームの先端プラズマヘッドが無い');
    assert.ok(rbCtx.calls.filter((c) => c.name === 'stroke').length >= 5, '反射ビームの多層オーラ＆フィラメントが不足');

    // ピックアップアイテム
    const kit = new RepairKit(fakeGame, 80, 80);
    const pkCtx = makeFakeCtx();
    pkCtx.arcTo = () => { };
    kit.draw(pkCtx);
    assert.ok(pkCtx.calls.some((c) => c.name === 'stroke'), 'ピックアップの金属ベゼル枠が無い');
});

test('HoverAttack2026: 町・植物・雪の木・つらら・工場・要塞基地のサーフェス質感強化と動的ライト・炎が機能する', async () => {
    const { Town } = await import('../src/js/world/town/Town.js');
    const { FlameParticle } = await import('../src/js/world/town/fireFx.js');
    const { MAT_ADOBE, MAT_METAL, MAT_PLANT, MAT_ICE } = await import('../src/js/world/town/chunks.js');
    const {
        TOWN_DETAIL_COLORS, FACTORY_DETAIL_COLORS, FORTRESS_BASE_DETAIL_COLORS,
    } = await import('../src/js/world/town/palette.js');

    const created = [];
    const createCanvas = (w, h) => {
        const cv = { width: w, height: h, ctx: makeFakeCtx() };
        cv.getContext = () => cv.ctx;
        created.push(cv);
        return cv;
    };

    const specs = [
        // 3面の町（窓灯り付き）
        {
            site: 'floor', style: 'A', kind: 'tower', x: 10, y: 10, w: 24, h: 32,
            parts: [
                { x: 0, y: 0, w: 24, h: 32, color: '#7d5a2a', mat: MAT_ADOBE, solid: true },
                { x: 8, y: 8, w: 4, h: 4, color: TOWN_DETAIL_COLORS.winLit, mat: 0, solid: false },
            ],
        },
        // 4面の植物
        {
            site: 'floor', style: 'P', kind: 'tallFern', soft: true, flora: 'leaf', x: 50, y: 10, w: 24, h: 32,
            parts: [{ rings: [[[2, 2], [22, 2], [22, 30], [2, 30]]], color: '#44641f', mat: MAT_PLANT, solid: true }],
        },
        // 5面の雪の木
        {
            site: 'floor', style: 'S', kind: 'fir', soft: true, flora: 'snow', x: 90, y: 10, w: 24, h: 36,
            parts: [{ rings: [[[12, 2], [22, 34], [2, 34]]], color: '#c3d0de', mat: MAT_PLANT, solid: true }],
        },
        // 5面のつらら
        {
            site: 'ceiling', style: 'I', kind: 'icicle', brittle: true, x: 130, y: 0, w: 12, h: 28, footX: 6,
            parts: [{ rings: [[[2, 0], [10, 0], [6, 28]]], color: '#8fb4d6', mat: MAT_ICE, solid: true }],
        },
        // 6面の工場
        {
            site: 'floor', style: 'F', kind: 'press', x: 160, y: 10, w: 24, h: 24,
            parts: [
                { x: 0, y: 0, w: 24, h: 24, color: '#5e636b', mat: MAT_METAL, solid: true },
                { x: 4, y: 4, w: 8, h: 4, color: FACTORY_DETAIL_COLORS.glass, mat: 0, solid: false },
                { x: 4, y: 16, w: 16, h: 2, color: FACTORY_DETAIL_COLORS.hazard, mat: 0, solid: false },
            ],
        },
        // 7面の要塞基地
        {
            site: 'floor', style: 'K', kind: 'lab', x: 200, y: 10, w: 32, h: 24,
            parts: [
                { x: 0, y: 0, w: 32, h: 24, color: '#a0a8b0', mat: MAT_METAL, solid: true },
                { x: 8, y: 6, w: 4, h: 4, color: FORTRESS_BASE_DETAIL_COLORS.signal, mat: 0, solid: false },
            ],
        },
    ];

    const town = new Town(specs, { createCanvas, isSolidTile: () => true });
    assert.equal(created.length, specs.length);
    for (let i = 0; i < specs.length; i++) {
        const fills = created[i].ctx.calls.filter((c) => c.name === 'fill').length;
        assert.ok(fills >= 2, `${specs[i].kind}: 2026年版サーフェス強化のパス塗りが不足 (${fills})`);
    }
    // 窓灯り・信号灯の動的ライトが抽出され、Town.draw で描画されること
    assert.ok(town.buildings[0].lights.length > 0, '3面の町の窓灯りが抽出されていない');
    assert.ok(town.buildings[5].lights.length > 0, '7面の基地の信号灯が抽出されていない');
    const drawCtx = makeFakeCtx();
    town.draw(drawCtx, { x: 0, y: 0, w: 400, h: 200 });
    assert.ok(drawCtx.calls.some((c) => c.name === 'createRadialGradient'), '建物の動的ライトグローが描かれていない');

    // 炎パーティクルの 2026 年版描画
    const flame = new FlameParticle(20, 20, 0, -1, 3, 20);
    const flCtx = makeFakeCtx();
    flame.draw(flCtx, 0.5);
    assert.ok(flCtx.calls.some((c) => c.name === 'createRadialGradient'), '炎の熱グローが無い');
    assert.ok(flCtx.calls.filter((c) => c.name === 'fill').length >= 2, '炎の舌＋白熱コアが無い');
});

test('HoverAttack2026: 自機バーナー光彩は背部ノズル位置にあり、自機弾(橙)・敵弾(黄)・自機グレネード(緑)・敵グレネード(赤)が区別される', async () => {
    const { PlayerBullet } = await import('../src/js/entities/PlayerBullet.js');
    const { EnemyBullet } = await import('../src/js/entities/EnemyBullet.js');
    const { Grenade } = await import('../src/js/entities/Grenade.js');

    // 1) 自機弾はオレンジ系・敵弾は黄色系、かつ描画サイズは敵弾と同等
    const pb = new PlayerBullet({}, 50, 50, 0);
    const eb = new EnemyBullet({}, 50, 50, 0, { sound: null });
    assert.equal(pb.bodyColor, '#FF8C24');
    assert.equal(eb.bodyColor, '#FFCC00');
    assert.equal(pb.drawRadius, eb.drawRadius, '自機弾の描画サイズが敵弾と同等になっていない');

    // 2) 自機グレネードは緑系、敵グレネードは赤系
    const pg = new Grenade({}, 50, 50, 0);
    const eg = new Grenade({}, 50, 50, 0);
    eg.isPlayerOwned = false;
    const pgCtx = makeFakeCtx();
    const egCtx = makeFakeCtx();
    pg.draw(pgCtx);
    eg.draw(egCtx);
    const pgColors = pgCtx.calls.filter((c) => c.name === 'set:fillStyle').map((c) => c.args[0]);
    const egColors = egCtx.calls.filter((c) => c.name === 'set:fillStyle').map((c) => c.args[0]);
    assert.ok(pgColors.includes('#4A7A4C'), '自機グレネードが落ち着いた緑系になっていない');
    assert.ok(egColors.includes('#B83228'), '敵グレネードが赤系になっていない');

    // 3) LightingPass: プレイヤーのバーナー光彩は足元(p.y + p.height + 6)ではなく _hoverNozzle() 基準
    const lp = new LightingPass();
    const ctx = makeFakeCtx();
    lp.drawBloom(ctx, {
        camera: { x: 0, y: 0 },
        canvas: { width: 800, height: 600 },
        player: {
            alive: true, x: 100, y: 100, width: 16, height: 24, hovering: true, overdriveActive: false,
            _hoverNozzle: () => ({ x: 104, y: 114 }),
        },
        projectiles: [
            { alive: true, x: 150, y: 110, townKind: 'bullet', isPlayerOwned: true },
            { alive: true, x: 170, y: 110, townKind: 'grenade', isPlayerOwned: true },
            { alive: true, x: 190, y: 110, townKind: 'grenade', isPlayerOwned: false },
        ],
        enemyBullets: [
            { alive: true, x: 210, y: 110, isPlayerOwned: false },
        ],
    }, 1000);
    // stampLight のフォールバック arc 呼び出しで、ノズル直下(x=104, y=119)が描かれ、足元(y=130)は描かれないこと
    const arcs = ctx.calls.filter((c) => c.name === 'arc').map((c) => ({ x: c.args[0], y: c.args[1], r: c.args[2] }));
    assert.ok(arcs.some((a) => a.x === 104 && a.y === 119), 'バーナー光彩がノズル直下に配置されていない');
    assert.ok(!arcs.some((a) => a.y >= 128), '足元位置にライトが残っている');
    // 自機MG弾と敵通常弾のブルーム半径が同じ控えめサイズであること
    const pBulletArc = arcs.find((a) => a.x === 150);
    const eBulletArc = arcs.find((a) => a.x === 210);
    assert.ok(pBulletArc && eBulletArc, '自機弾・敵弾のブルームが見つからない');
    assert.equal(pBulletArc.r, eBulletArc.r, '自機弾と敵弾のブルームサイズが異なる');

    // 4) クロスヘアは高視認性イエロー、HUD 武器選択はオレンジ系統であること
    const { COLOR_CROSSHAIR } = await import('../src/js/utils/Constants.js');
    const { HUD } = await import('../src/js/ui/HUD.js');
    assert.ok(COLOR_CROSSHAIR.startsWith('rgba(255, 255, 0'), `クロスヘア色がイエローでない: ${COLOR_CROSSHAIR}`);
    const hudCtx = makeFakeCtx();
    const hud = Object.create(HUD.prototype);
    hud._drawWeaponSlots(hudCtx, {
        missiles: 10, grenades: 5, mgBurstLeft: 16, mgReloadTimer: 0, currentWeapon: 'mg',
    }, 20, 100);
    const hudFills = hudCtx.calls.filter((c) => c.name === 'set:fillStyle').map((c) => c.args[0]);
    assert.ok(hudFills.includes('#FF962A'), 'HUD 武器選択バーがオレンジ系になっていない');
    assert.ok(hudFills.includes('#FFA038'), 'HUD 選択中武器ラベルがオレンジ系になっていない');
});

test('HoverAttack2026: 全7ステージで固有の洞窟背景テーマと中景大気が描き分けられる', async () => {
    const { CaveBackdrop, resolveStageTheme } = await import('../src/js/world/CaveBackdrop.js');
    const { STAGE_PALETTES, STAGE_ENVIRONMENTS } = await import('../src/js/utils/Constants.js');
    const { SeededRNG } = await import('../src/js/utils/SeededRNG.js');

    const themes = STAGE_ENVIRONMENTS.map((row, i) => resolveStageTheme(STAGE_PALETTES[i].fill, row.backdrop));
    // 全7ステージが重複ゼロの固有テーマを持つこと
    assert.equal(new Set(themes).size, STAGE_PALETTES.length, `ステージテーマが重複している: ${themes.join(',')}`);
    assert.deepEqual(themes, ['cave_mine', 'cave_orb', 'cave_town', 'wet', 'snow', 'fog', 'machine']);

    const savedDoc = globalThis.document;
    globalThis.document = {
        createElement: () => {
            const ctx = makeFakeCtx();
            return { width: 0, height: 0, getContext: () => ctx, _ctx: ctx };
        },
    };
    try {
        const lp = new LightingPass();
        for (let i = 0; i < STAGE_PALETTES.length; i++) {
            const bd = new CaveBackdrop(2400, 1200, STAGE_PALETTES[i].fill, new SeededRNG(11), STAGE_ENVIRONMENTS[i].backdrop);
            assert.equal(bd.theme, themes[i]);
            assert.ok(bd.canvas._ctx.calls.length > 30, `stage ${i + 1}: 遠景描画が不足`);

            const atmCtx = makeFakeCtx();
            lp.drawAtmosphere(atmCtx, 100, 50, 1366, 768, bd.theme, 1500);
            assert.ok(atmCtx.calls.length > 10, `stage ${i + 1}: 中景大気描画が空`);
        }
    } finally {
        globalThis.document = savedDoc;
    }
});

test('HoverAttack2026: 操作説明デモ画面（HOW TO PLAY）が2026年版ヘッダ・ページ表示・ドッキング図解・立体操作図で描かれる', () => {
    const renderer = new ScreenRenderer({ canvas: { width: 1366, height: 768 } });

    const ctx1 = makeFakeCtx();
    renderer.drawHowToPlay(ctx1, 0);
    const texts1 = ctx1.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
    assert.ok(texts1.includes('HOW TO PLAY'), '2026年版見出し HOW TO PLAY が無い');
    assert.ok(texts1.includes('PAGE 01 / 02'), '1ページ目のページ表示が無い');
    assert.ok(texts1.includes('DOCK / RESUPPLY'), '2026年版ドッキング図解キャプションが無い');
    assert.ok(ctx1.calls.some((c) => c.name === 'arc'), '2026年版ミニ HA-26 ドーム頭の円弧が無い');

    const ctx2 = makeFakeCtx();
    renderer.drawHowToPlay(ctx2, 1);
    const texts2 = ctx2.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
    assert.ok(texts2.includes('HOW TO PLAY'), '2ページ目に見出しが無い');
    assert.ok(texts2.includes('PAGE 02 / 02'), '2ページ目のページ表示が無い');
    assert.ok(texts2.includes('■ LEFT HAND') && texts2.includes('■ RIGHT HAND'), '操作図の左右見出しが無い');
});

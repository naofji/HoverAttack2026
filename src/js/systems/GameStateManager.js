// ============================================
// Game State Manager - State transitions, restart, respawn
// ============================================

import { Map } from '../world/Map.js';
import { StageEnvironment } from '../world/StageEnvironment.js';
import { Player } from '../entities/Player.js';
import { Carrier } from '../entities/Carrier.js';
import { HUD } from '../ui/HUD.js';
import { SeededRNG } from '../utils/SeededRNG.js';
import { stageSeed } from '../utils/WeekSeed.js';
import { audioManager } from '../audio/AudioManager.js';

export class GameStateManager {
    constructor(game) {
        this.game = game;
    }

    /**
     * Reset the level. Used by restart, stage select, continue, and nextMission.
     * @param {boolean} resetScore - If true, reset score and missionsCompleted (full restart)
     * @param {{preserveLives?: boolean, playerLives?: number|null, carrierLives?: number|null}} [opts]
     */
    resetLevel(resetScore = false, { preserveLives = false, playerLives = null, carrierLives = null } = {}) {
        const game = this.game;

        // ステージクリア後の次面進行（nextMission）や途中セーブ再開では残機を持ち越す。
        // フルリスタート（resetScore=true）や面セレクト（preserveLives=false）では初期値へ戻す
        const prevCarrierLives = (preserveLives && !resetScore && game.carrier && game.carrier.lives > 0)
            ? game.carrier.lives : null;
        const prevPlayerLives = (preserveLives && !resetScore && game.player && game.player.lives > 0)
            ? game.player.lives : null;
        const nextCarrierLives = (typeof carrierLives === 'number' && carrierLives > 0)
            ? Math.floor(carrierLives) : prevCarrierLives;
        const nextPlayerLives = (typeof playerLives === 'number' && playerLives > 0)
            ? Math.floor(playerLives) : prevPlayerLives;

        if (resetScore) {
            game.score = 0;
            game.missionsCompleted = game.debugStartMission ?? 0;
            game.totalTime = 0;
            game.stageResults = [];
        }

        // 3面の町の炎のループは町が毎 tick 止める作りなので、町の無い面へ移ると誰も止めない。
        // 面を作り直すたびにここで止めておく（念のための止め。ふだんは Town.update が止めている）
        audioManager.stopTownFire();
        game.missionTimer = 0;
        game.pendingTimeBonus = 0;
        game.currentLifeBonus = 0;
        game.targetLifeBonus = 0;
        game.clearAttackerLives = 0;
        game.clearCarrierLives = 0;
        game.slotRunning = false;
        game.stageStartScore = game.score;
        game.stageTop5Time = false;
        game.stageTop5Score = false;

        game.projectiles = [];
        game.particles = [];
        game.smokeScreens = [];   // 前ステージの煙が残ると開幕から視界が塞がる
        game.landmines = [];
        game.barriers = [];   // 7面の要塞のバリア
        game.electricFloors = [];   // 同、電流の床
        game.enemies = [];
        game.enemyBullets = [];
        // 落ちているアイテム。種類ごとの配列だった頃、missileKits だけここで空にし忘れていて、
        // 前の面で拾い残したミサイル補給とオーバードライブが次の面へ持ち越されていた。1本にまとめたのはそのため
        game.pickups = [];
        game.storageTowers = [];   // 格納塔（お宝の入れ物）。前の面の塔を残さない
        game.orbs = [];            // 2面の Orb。死んで復帰しても動いた場所のまま残り、面のやり直しで元に戻る
        game.autoAimTarget = null;
        game.autoAimLockedEnemy = null;
        game.base = null;
        game.flag = null;
        game.gameState = 'playing';

        // 前ステージの破壊演出が残っていると、新ステージの開幕でカメラが
        // 前の撃破地点に釘付けになる
        if (game.deathHold) game.deathHold.clear();

        // Clear any emergency-defense alert from a previous mission before
        // spawning fresh enemies below, so new spawns don't inherit a stale flag.
        game.baseEmergencyAlert = false;
        game.emergencyTargetBase = null;
        game.baseEmergencyAlertStartTime = 0;

        // Regenerate map (seeded per week + mission for reproducibility)
        game.rng = new SeededRNG(stageSeed(game.weekSeed, game.missionsCompleted));
        game.map = new Map(game, game.missionsCompleted);
        game.env = new StageEnvironment(game, game.missionsCompleted);
        game.hud = new HUD(game);

        const spawnPos = game.spawnManager.findSpawnPosition(5, 5, 12, 10);
        game.carrier = new Carrier(game, spawnPos.x, spawnPos.y);
        game.player = new Player(
            game,
            game.carrier.x + game.carrier.width / 2 - 10,
            game.carrier.y - 24
        );
        if (nextCarrierLives !== null) game.carrier.lives = nextCarrierLives;
        if (nextPlayerLives !== null) game.player.lives = nextPlayerLives;
        game.player.docked = true;
        game.camera.follow(game.player);
        game.camera.snapToTarget();

        game.simAccumulator = 0;
        game.simAlpha = 1;

        // Recreate landmines and enemies
        game.spawnManager.spawnLandmines();
        game.spawnManager.spawnStorageTowers();   // 格納塔（今は7面の要塞のお宝だけ。他の面は空振り）
        game.spawnManager.spawnOrbs();   // 2面の Orb（押せて転がる鉱物。他の面は空振り）
        game.spawnManager.spawnBarriers();   // 同、電磁パルスのバリア
        game.spawnManager.spawnElectricFloors();   // 同、電流の床
        game.spawnManager.spawnEnemies();

        // Remember the furthest stage reached locally (gates the ranking attract screen).
        if (typeof game._recordStageReached === 'function') game._recordStageReached();
    }

    /** Full restart (from game over) */
    restart() {
        this.resetLevel(true);
    }

    /** Continue to next mission (score and lives preserved) */
    nextMission() {
        this.resetLevel(false, { preserveLives: true });
    }

    /** Respawn the player on carrier */
    respawnPlayer() {
        const game = this.game;
        if (game.carrier && game.carrier.alive) {
            game.player.respawn(
                game.carrier.x + game.carrier.width / 2 - game.player.width / 2,
                game.carrier.y - game.player.height
            );
            game.player.docked = true;
        }
    }

    /** Respawn the carrier at its original position */
    respawnCarrier() {
        const game = this.game;
        if (game.carrier) {
            game.carrier.respawn();
            game.camera.follow(game.carrier);
            game.camera.snapToTarget();
        }
    }
}

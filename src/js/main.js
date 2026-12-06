// ============================================
// Main Game Entry Point - v1.0
// ============================================

// Guarded so this module can be imported in a DOM-less test environment
// (e.g. `node --test`) purely to unit-test plain methods on `Game`.
if (typeof window !== 'undefined') {
    window.onerror = function (msg, url, loc) {
        const div = document.createElement('div');
        div.style.position = 'absolute'; div.style.zIndex = '9999'; div.style.background = 'red';
        div.style.color = 'white'; div.style.padding = '10px'; div.style.fontSize = '20px';
        div.textContent = `ERROR: ${msg.toString()} at ${loc}`;
        document.body.appendChild(div);
    };
}

import { Input } from './utils/Input.js';
import {
    CANVAS_WIDTH, CANVAS_HEIGHT,
    COLOR_CAVE_BG,
    DEATH_HOLD_FRAMES,
    VOLUME_HUD_FRAMES,
    AUTO_AIM_LEAD_WINDOW, AUTO_AIM_LEAD_DEADZONE,
    LEADERBOARD_URL,
    VOLUME_STEP_COARSE,
    AUTO_AIM_HOLD_TENTHS_DEFAULT,
    VIEW_CULL_MARGIN,
    CONTINUE_COUNTDOWN_MS, GAMEOVER_WAIT_MS,
    STAGE_COUNT,
} from './utils/Constants.js';
import { stepHoldKey, initialHoldState } from './utils/holdKey.js';
import { loadSettings, stepSetting } from './utils/settings.js';
import { nextMiniMapCorner } from './ui/minimapPlacement.js';
import { SeededRNG } from './utils/SeededRNG.js';
import { getCurrentWeek, stageSeed } from './utils/WeekSeed.js';
import { toggleFullscreen } from './utils/fullscreen.js';
import { Map } from './world/Map.js';
import { Camera } from './world/Camera.js';
import { StageEnvironment } from './world/StageEnvironment.js';
import { LightingPass } from './world/LightingPass.js';
import { Player } from './entities/Player.js';
import { Carrier } from './entities/Carrier.js';
import { HUD } from './ui/HUD.js';
import { PostFX } from './ui/PostFX.js';
import { Crosshair } from './ui/Crosshair.js';
import { ScreenRenderer } from './ui/ScreenRenderer.js';
import { CollisionManager } from './systems/CollisionManager.js';
import { SpawnManager } from './systems/SpawnManager.js';
import { GameStateManager } from './systems/GameStateManager.js';
import { DeathHold } from './systems/DeathHold.js';
import { HighScoreManager } from './systems/HighScoreManager.js';
import { StageRankingManager } from './systems/StageRankingManager.js';
import { SaveManager } from './systems/SaveManager.js';
import { OnlineLeaderboard } from './systems/OnlineLeaderboard.js';
import { audioManager } from './audio/AudioManager.js';
import { AimLeadTracker } from './utils/aimLead.js';
import { positionalVolume } from './utils/audioFalloff.js';
import { MODES } from './utils/modes.js';
import { computeTimeBonus, TIME_BONUS_BASE_MULT } from './utils/scoring.js';
import { advanceAccumulator, SIM_STEP, MAX_TICKS } from './utils/timestep.js';
import { snapshotEntity, interpolateEntity, restoreEntity } from './utils/renderInterp.js';
import { isInView } from './utils/viewCull.js';
import { updateOrbs } from './systems/orbInteractions.js';
import { SettingsFlow } from './ui/flows/settingsFlow.js';
import { AttractFlow } from './ui/flows/attractFlow.js';
import { OnlineFlow } from './systems/OnlineFlow.js';
import { CombatActions } from './systems/CombatActions.js';
import { SpawnEffects } from './systems/SpawnEffects.js';
import { AutoAim } from './systems/AutoAim.js';
import { LoopSounds } from './systems/LoopSounds.js';
import { Alerts } from './systems/Alerts.js';
import { Landmines } from './systems/Landmines.js';
import { MissionClear } from './systems/MissionClear.js';
import { EnemyHealthBar } from './ui/enemyHealthBar.js';
import { DEMO_CYCLE_STATES, DEMO_SCREEN_DRAWERS } from './ui/flows/demoScreens.js';

// テストと main.js 自身が使う。表の実体は ui/flows/demoScreens.js
export { DEMO_CYCLE_STATES, DEMO_SCREEN_DRAWERS };

// ============================================
// Game Object
// ============================================
export const Game = {
    canvas: null,
    ctx: null,
    lastTime: 0,

    // Core systems
    input: null,
    map: null,
    volumeHudTimer: 0,      // BGM音量インジケータの残り表示フレーム
    camera: null,
    hud: null,
    crosshair: null,
    lighting: null,
    postFx: null,
    // Shift のタップ／長押しを見分けるための計測。utils/holdKey.js が進める
    shiftHold: initialHoldState(),

    // Managers
    collisionManager: null,
    spawnManager: null,
    stateManager: null,
    deathHold: null,
    screenRenderer: null,
    highScoreManager: null,

    // Entities
    player: null,
    carrier: null,
    projectiles: [],
    particles: [],
    smokeScreens: [],          // artillery が張った煙幕。視界と Auto Aim を遮る
    landmines: [],
    enemies: [],
    enemyBullets: [],
    // 落ちているアイテム（リペア・ミサイル補給・オーバードライブ・Auto Aim・残機）。どれも PickupItem で、
    // 拾ったときの効果は各アイテムが持つので1本の配列で足りる。以前は種類ごとに4本あり、
    // 面の作り直しで1本だけ空にし忘れて前の面の拾い残しが持ち越された（GameStateManager.resetLevel）
    pickups: [],
    barriers: [],   // 7面の要塞の電磁パルスのバリア
    electricFloors: [],   // 同、廊下の電流の床
    storageTowers: [],    // 格納塔（壊すとお宝が出る。今は7面の要塞の奥だけ）
    orbs: [],             // 2面の Orb（押せて転がる壊せない鉱物。systems/orbInteractions.js）
    autoAimTarget: null,       // world coords {x,y} of snapped enemy, or null
    autoAimLeadPoint: null,    // 着弾予定地点 {x,y}。照準ではなくリードマーカーの位置
    autoAimLockedEnemy: null,  // 現在ロック中の敵エンティティ参照
    aimLead: new AimLeadTracker(AUTO_AIM_LEAD_WINDOW, AUTO_AIM_LEAD_DEADZONE), // 偏差射撃用の敵速度計測
    grenadeTrajectory: null,   // 長押し中のグレネード軌道プレビュー {points, landX, landY}
    leftClickSuppress: false,  // グレネード投擲時の左クリック誤射防止用フラグ
    flag: null,

    // Game state
    score: 0,
    debugStartMission: 0, // デバッグ用開始ミッション（0=Mission1, 6=Mission7）。本番は 0 に戻す
    // デバッグ用の無敵モード。true にすると自機と母艦がダメージを受けず、
    // ミサイルとグレネードも減らない（撃ち放題）。先の面の演出を止めずに
    // 見て回るためのもので、**本番は false に戻す**。
    // ON の間は HUD の右上に INVINCIBLE と出るので、戻し忘れには気づける
    debugInvincible: false,
    missionsCompleted: 0,
    runTries: 1,          // 今のランがセーブ地点から何回目か。通常スタートは 1
    stageSelectRun: false, // 面セレクトから始めたランか（週スコアに出さない）
    mode: 'normal',       // 'normal' | 'newtype'
    gameSpeed: MODES.normal.gameSpeed,
    simAccumulator: 0,
    simAlpha: 1,
    gameState: 'title', // 'title' | 'playing' | 'settings' | 'gameover' | 'mission_clear' | 'game_clear' | 'ranking_entry' | 'local_ranking_display' | 'global_ranking_display' | 'stage_ranking_display' | 'wall_of_fame_display' | 'stage_select'
    settings: null,          // init() で loadSettings() が入れる
    settingsIndex: 0,        // 設定画面で選択中の行
    settingsReturnTo: null,  // 設定画面を閉じたときに戻る状態
    confirmingQuit: false,   // 途中終了の確認中か
    quitChoiceYes: false,    // 確認中のカーソル。既定は NO（押し間違いで進行を捨てない）
    showingControls: false,  // 設定画面に操作一覧を重ねているか
    showMiniMap: false,
    miniMapAlpha: 0,
    stateTimer: 0,
    titleMenuIndex: 0,    // タイトルのメニューで選んでいる行（0..titleMenuItems().length-1）
    stageSelectIndex: 1,  // 面セレクトで選んでいる面（1..saveManager.reached）
    stageDisplayIndex: 0,   // which stage (0..6) the attract screen is showing
    stageDisplayTimer: 0,   // sub-timer for auto-advance
    playerNameInput: "",
    proximityAlertActive: false,
    baseEmergencyAlert: false,
    emergencyTargetBase: null,
    baseEmergencyAlertStartTime: 0,

    // Time & Bonus Tracking
    totalTime: 0,
    missionTimer: 0,
    currentTimeBonus: 0,
    targetTimeBonus: 0,
    currentLifeBonus: 0,
    targetLifeBonus: 0,
    clearAttackerLives: 0,
    clearCarrierLives: 0,
    slotRunning: false,
    localRankIndex: -1,
    globalRankIndex: -1,
    stageStartScore: 0,
    stageResults: [],
    stageTop5Time: false,
    stageTop5Score: false,

    // ==========================================
    // INITIALIZATION
    // ==========================================
    init() {
        this.canvas = document.getElementById('gameCanvas');
        // メインキャンバスは不透明なので alpha: false を指定し、ブラウザ側の合成コストを下げる
        this.ctx = this.canvas.getContext('2d', { alpha: false });
        this.canvas.width = CANVAS_WIDTH;
        this.canvas.height = CANVAS_HEIGHT;

        // 設定は音より先に読む。AudioContext がまだ無くても applySettings() は
        // 値を覚えておき、音を作るときに反映される
        this.settings = loadSettings();
        audioManager.applySettings(this.settings);

        console.log('HoverAttack2026 Initializing...');

        this.input = new Input(this.canvas);

        // 別アプリへのフォーカス移動やタブ切替で keyup を取り逃がすのを防ぎ、
        // プレイ中なら自機が暴走・被弾しないようポーズ（設定画面）へ遷移する。
        window.addEventListener('blur', () => this._handleFocusLoss());
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this._handleFocusLoss();
        });

        // Weekly deterministic seed: same ISO week => same stages for everyone.
        this.week = getCurrentWeek();
        this.weekSeed = this.week.seed;
        this.rng = new SeededRNG(stageSeed(this.weekSeed, this.missionsCompleted));

        this.map = new Map(this, this.missionsCompleted);
        // 面の環境（霧・雪・地底湖）。map の後（水タイルを読む）、Carrier/Player の前
        this.env = new StageEnvironment(this, this.missionsCompleted);
        this.camera = new Camera(this);
        this.hud = new HUD(this);
        this.crosshair = new Crosshair(this);
        this.lighting = new LightingPass();
        this.postFx = new PostFX();

        this.collisionManager = new CollisionManager(this);
        this.spawnManager = new SpawnManager(this);
        this.stateManager = new GameStateManager(this);
        this.deathHold = new DeathHold(DEATH_HOLD_FRAMES);
        this.screenRenderer = new ScreenRenderer(this);
        this.highScoreManager = new HighScoreManager(this.week.weekId);
        this.stageRankingManager = new StageRankingManager(this.week.weekId);
        // 途中セーブと面セレクトの解放。週IDで無効化されるので、
        // highScoreManager と同じくここ（週が確定した直後）で作る。
        this.saveManager = new SaveManager(this);
        this.onlineLeaderboard = new OnlineLeaderboard(LEADERBOARD_URL);
        this.onlineData = null;                       // { weekId, ranking, fame } when loaded
        // 'idle' = まだ一度も取りに行っていない。以前はここが 'loading' で、
        // 何も走っていないのに「取得中」を名乗っていた（_ensureOnlineData が
        // 取得中と区別できなくなる）。
        this.onlineStatus = LEADERBOARD_URL ? 'idle' : 'offline';

        const spawnPos = this.spawnManager.findSpawnPosition(5, 5, 12, 10);
        this.carrier = new Carrier(this, spawnPos.x, spawnPos.y);
        this.player = new Player(this, this.carrier.x + this.carrier.width / 2 - 10, this.carrier.y - 24);
        this.player.docked = true;

        this.spawnManager.spawnLandmines();
        this.spawnManager.spawnStorageTowers();  // 格納塔（今は7面の要塞のお宝だけ。他の面は空振り）
        this.spawnManager.spawnBarriers();   // 7面の要塞の電磁パルスのバリア
        this.spawnManager.spawnElectricFloors();   // 同、電流の床
        this.spawnManager.spawnEnemies();

        this.camera.follow(this.player);
        this.camera.snapToTarget();

        console.log('HoverAttack2026 Ready!');
        window.Game = this;

        audioManager.playTitleBGM();
        this._boundLoop = this.loop.bind(this);
        requestAnimationFrame(this._boundLoop);
    },

    /**
     * ウィンドウのフォーカス喪失・タブ非表示時の安全処理。
     * 押しっぱなし判定が残らないよう全入力をリセットし、プレイ中であればポーズ（設定画面）へ遷移する。
     * すでにポーズ中やタイトル・ランキング等の別画面にいる場合は状態を上書きしない（冪等）。
     */
    _handleFocusLoss() {
        if (this.input?.resetAll) this.input.resetAll();
        this.shiftHold = initialHoldState();
        if (this.gameState === 'playing') {
            this._openSettings('playing');
        }
    },

    // ==========================================
    // UPDATE
    // ==========================================
    update(deltaTime) {
        // Escape / P で設定画面を開閉する。
        //
        // 全画面中の Escape はブラウザが全画面解除に使い、そのときの keydown は
        // ページへ渡ってこないと見られる（下の M キーのコメント参照）。つまり
        // 全画面では「1回目で全画面解除、2回目でメニュー」になりうるので、
        // 全画面を保ったまま開ける P を主の操作として案内する。
        const wantsMenu = this.input.isKeyPressed('Escape') || this.input.isKeyPressed('KeyP');
        if (wantsMenu) {
            // 操作一覧を重ねている間は、まずそれを閉じる。ここを飛ばすと
            // Escape / P で設定画面ごと閉じてしまい、戻り先を1段間違える
            if (this.gameState === 'settings' && this.showingControls) {
                this.showingControls = false;
                return;
            }
            if (this.gameState === 'settings') {
                this._closeSettings();
                return;
            }
            if (this.gameState === 'playing' || this.gameState === 'title') {
                this._openSettings(this.gameState);
                return;
            }
            // それ以外の画面（ランキング等）は従来どおり Escape でタイトルへ
            if (this.input.isKeyPressed('Escape')) {
                this._enterDemoState('title');
                return;
            }
        }

        this._tickVolumeHud();
        this._updateVolumeControl();
        // ゲームオーバーで引いた効果音を戻す。'playing' に入る経路が
        // 8箇所あるので、個別に呼ばずここでまとめて面倒を見る。
        if (this.gameState === 'playing') audioManager.resumeSe();

        // M で全画面を切り替える。カーソルが canvas の外に出やすいのが
        // 元々の不満だったので、画面いっぱいに広げて外に出る余地を減らす狙い。
        // ranking_entry だけは除外する。名前入力中の M キー押下は
        // getTypedChars() で文字としても消費されるため、除外しないと
        // 「MAX」などと打つたびに全画面が切り替わってしまう
        // （_updateVolumeControl() が「-」を除外しているのと同じ理由）。
        // なお全画面はブラウザ仕様で Escape でも解除される。Chrome/Firefox は
        // 全画面解除に Escape を使ったとき keydown 自体を握って渡してこないため、
        // 想定では「1回目の Escape は全画面解除のみ、2回目でミッション離脱」に
        // 分かれるはず（同時に両方起きるわけではない）。ただし未確認 — 実機で確かめること。
        if (this.gameState !== 'ranking_entry' && this.input.isKeyPressed('KeyM')) toggleFullscreen();

        // プレイ中以外では長押しの計測を寝かせる。押したまま画面が変わって戻ってきたときに、
        // たまった時間で即発火するのを防ぐ。抜ける経路は設定画面・ミッションクリア・
        // ゲームオーバーと複数あるので、出口ごとに書かず「プレイ中でなければ常に初期化」で受ける
        if (this.gameState !== 'playing') this.shiftHold = initialHoldState();

        this._updateGameState(deltaTime);
    },

    /**
     * 「+」で BGM を上げ、「-」で下げる。どの画面でも効く。
     *
     * ランキングの名前入力中だけは無視する。「-」は名前に使える文字なので、
     * 名前を打っているつもりで BGM が下がると訳が分からなくなる。
     * 判定に e.key を使うのは、JIS 配列の「+」が e.code だと Semicolon に
     * なって US 配列と食い違うため。
     */
    _updateVolumeControl() {
        if (this.gameState === 'ranking_entry') return;

        let direction = 0;
        if (this.input.isCharPressed('+', '=')) direction = +1;
        else if (this.input.isCharPressed('-', '_')) direction = -1;
        if (direction === 0) return;

        // 付け替え前は BGM 音量を直接動かしていた。設定画面ができた今は
        // 「全体音量」を動かす。プレイ中にポーズを挟まず片手で下げられる
        // ほうが速いので、-/+ は残してある。刻みは粗いほう（10%）
        this.settings = stepSetting(this.settings, 'masterVolume', direction, VOLUME_STEP_COARSE);
        this._saveSettings();
        this.volumeHudTimer = VOLUME_HUD_FRAMES;
    },

    /** 音量表示の残り時間を数え下げる。 */
    _tickVolumeHud() {
        if (this.volumeHudTimer > 0) this.volumeHudTimer--;
    },

    // ==========================================
    // GAME STATE MACHINE
    // ==========================================
    _updateGameState(deltaTime) {
        switch (this.gameState) {
            case 'title': return this._updateTitle(deltaTime);
            case 'how_to_play': return this._updateHowToPlay(deltaTime);
            case 'local_ranking_display': return this._updateLocalRanking(deltaTime);
            case 'global_ranking_display': return this._updateGlobalRanking(deltaTime);
            case 'stage_ranking_display': return this._updateStageRankingDisplay(deltaTime);
            case 'wall_of_fame_display': return this._updateWallOfFameDisplay(deltaTime);
            case 'ranking_entry': return this._updateRankingEntry();
            case 'gameover': return this._updateGameOver(deltaTime);
            case 'game_clear': return this._updateGameClear(deltaTime);
            case 'mission_clear': return this._updateMissionClear();
            case 'settings': return this._updateSettings();
            case 'stage_select': return this._updateStageSelect();
            case 'playing': return this._updatePlaying(deltaTime);
        }
    },

    /** Highest stage number the player has reached locally (persisted, not weekly). */
    maxStageReached() {
        try {
            return Math.min(STAGE_COUNT, Number(localStorage.getItem('hoverattack2026_max_stage_reached') || 0));
        } catch (e) {
            return 0;
        }
    },

    /** Record that the player has reached the current stage (call at stage start). */
    _recordStageReached() {
        const stage = Math.min(STAGE_COUNT, this.missionsCompleted + 1);
        try {
            const prev = Number(localStorage.getItem('hoverattack2026_max_stage_reached') || 0);
            if (stage > prev) localStorage.setItem('hoverattack2026_max_stage_reached', String(stage));
        } catch (e) {
            /* ignore storage failures */
        }
        // 面セレクトの解放は**週ごと**に消える。上の旧キーは週非依存のままにする
        // ——あちらは面別ランキング表示画面の出現ゲート(_availableDemoStates)に
        // 使われていて、週別にすると週明けにその画面が出なくなる。
        if (this.saveManager) this.saveManager.recordReached(stage);
    },

    _updateGameOver(deltaTime) {
        this.stateTimer += deltaTime;

        if (this.canContinueHere()) {
            if (this.input.isKeyPressed('KeyC')) {
                this.continueFromSave();
                return;
            }
            // カウントダウンを待ってから従来の流れへ。放置すればランキング登録に
            // 進むので、見逃しても手順が止まらない（既存の自動遷移の性格を保つ）
            if (this.stateTimer > CONTINUE_COUNTDOWN_MS) this._tryGoToRanking();
            return;
        }

        if (this.stateTimer > GAMEOVER_WAIT_MS) this._tryGoToRanking();
    },

    /**
     * ここでコンティニューを出せるか。
     * **面セレクトのランでは出さない** — セーブは通しラン専用で、単発の
     * タイムアタックから通しランの続きへ飛べてしまうのは筋が通らない。
     */
    canContinueHere() {
        return !this.stageSelectRun && !!(this.saveManager && this.saveManager.save);
    },

    /** CONTINUE? の残り秒。描画用（0 未満にはしない）。 */
    continueSecondsLeft() {
        return Math.max(0, Math.ceil((CONTINUE_COUNTDOWN_MS - this.stateTimer) / 1000));
    },

    /** セーブ地点から再開する。トライ数の加算と保存は SaveManager の仕事。 */
    continueFromSave() {
        if (!this.saveManager.applyContinue()) return;
        this._restoreFullscreen();
        this.gameState = 'playing';
        // セーブからの再開は必ず通しラン。_enterDemoState 側の変更だけでも
        // canContinueHere() の !stageSelectRun 側の道は塞がるが、ここでも
        // 明示しておく二重の安全側（呼び出し経路が増えても再開後は必ず false）。
        this.stageSelectRun = false;
        // resetScore = false。applyContinue が入れたスコア・累計時間と、セーブ時の残機を引き継ぐ
        const saved = this.saveManager.save;
        this.stateManager.resetLevel(false, {
            playerLives: saved?.playerLives ?? null,
            carrierLives: saved?.carrierLives ?? null,
        });
        audioManager.startBGM(this.missionsCompleted);
    },

    _updateGameClear(deltaTime) {
        this.stateTimer += deltaTime;
        if (this._updateTimeBonusSlot(true)) return;
        if (this.stateTimer > 7000) this._tryGoToRanking();
    },

    _updateMissionClear() {
        if (this._updateTimeBonusSlot(false)) return;

        // S だけ先に見る。下の決定の判定に混ぜると、セーブと前進が二重に走る。
        // 払えないときは**無反応**にする（連打で 10000 点を失う事故を防ぐため、
        // 確認ダイアログではなく専用キーにしてある）。
        if (this.input.isKeyPressed('KeyS')) {
            if (!this.saveManager.canSaveNow()) return;
            this.saveManager.saveHere();
            this._advanceToNextMission();
            return;
        }

        // 決定は ENTER（＋クリック）。**以前は「任意の文字キーでも進む」だった**が、
        // タイトルと面セレクトを ENTER 決定に統一したのに合わせて揃えた。
        // W は手が覚えているので別名として残す。
        if (this._anyKeyOrClick() || this.input.isKeyPressed('KeyW')) {
            this._advanceToNextMission();
        }
    },

    /** 面クリア画面から次の面へ。セーブの有無で変わらない部分をまとめた。 */
    _advanceToNextMission() {
        this._restoreFullscreen();
        this.gameState = 'playing';
        this.stateManager.nextMission();
        audioManager.startBGM(this.missionsCompleted);
    },

    /**
     * `Shift` のタップと長押しを振り分ける。
     *
     * タップ（しきい値未満で離す）＝クロスヘアロック、長押し＝Auto Aim の解除／再開。
     * 押した瞬間にロックを切り替える作りだと、長押しのたびにロックが道連れになるので、
     * **タップは離したときに確定させる**（判定は utils/holdKey.js）。
     *
     * プレイ中だけに閉じてあるのは `F` キーと同じ理由 — `this.player` は
     * `'settings'`（ポーズ中）や `'mission_clear'` でも alive かつ未ドックのまま残るので、
     * 自機の状態を見るだけでは「プレイ中限定」にならない。撃てるのはプレイ中だけなので、
     * プレイ外でロックしても使い道がない。
     */
    _updateShiftKey(deltaTime) {
        const down = this.input.isKeyDown('ShiftLeft') || this.input.isKeyDown('ShiftRight');
        // 設定は 1/10 秒で持っているのでミリ秒に直す
        const tenths = this.settings?.autoAimHoldTenths ?? AUTO_AIM_HOLD_TENTHS_DEFAULT;
        const { state, tap, hold } = stepHoldKey(this.shiftHold, down, deltaTime, tenths * 100);
        this.shiftHold = state;

        if (tap) {
            this.input.crosshairLocked = !this.input.crosshairLocked;
            if (this.input.crosshairLocked) {
                const world = this.input.getMouseWorld(this.camera);
                this.input.lockedWorldX = world.x;
                this.input.lockedWorldY = world.y;
            }
        }

        // 長押しが効くのは Auto Aim を持っているときだけ。持っていない間に反転できると、
        // 次に拾ったときの状態が「いつ長押ししたか」で決まってしまう
        if (hold && this.player && this.player.autoAimTimer > 0) {
            this.player.autoAimPaused = !this.player.autoAimPaused;
        }
    },

    // ==========================================
    // PLAYING STATE UPDATE
    // ==========================================
    _updatePlaying(deltaTime) {
        // Timers advance in real time (mode does not slow the clock).
        this.totalTime += deltaTime;
        this.missionTimer += deltaTime;

        // Per-frame input / one-shots (run once regardless of tick count).
        // タップでロックが今フレーム切り替わることがあるので、ミラーリングより先に判定する。
        // 後ろにすると「押した瞬間はまだ古いロック状態で描画される」1フレーム遅れが生まれる
        this._updateShiftKey(deltaTime);
        // ロック中: 内部マウス座標をクロスヘアのスクリーン位置に固定
        if (this.input.crosshairLocked) {
            this.input.mouse.x = this.input.lockedWorldX - this.camera.x;
            this.input.mouse.y = this.input.lockedWorldY - this.camera.y;
        }
        this._updateMiniMap();
        // ドッキング中も武器切り替え（pressWeaponKey）を受け付ける。
        // 射撃処理（_handleShooting）には別途 player.docked ガードがあるため誤射は起きず、
        // ドッキング中に武器を選んでおけば発進（Wキー）と同時にその武器を構えて出撃できる
        if (this.input.isKeyPressed('KeyF') && this.player && this.player.alive) {
            this.player.pressWeaponKey();
        }
        this._handleDocking();
        this._handleShooting();

        // Fixed-timestep physics, scaled by gameSpeed.
        const { ticks, remainder, alpha } = advanceAccumulator(
            this.simAccumulator, deltaTime * this.gameSpeed, SIM_STEP, MAX_TICKS
        );
        for (let t = 0; t < ticks; t++) this._simulationTick();
        this.simAccumulator = remainder;
        this.simAlpha = alpha;
    },

    _simulationTick() {
        this._snapshotPrevPositions();
        this._updateCarrier();
        this._updatePlayer();
        this._updateDeathHold();
        this._updateCamera();
        // 呼ぶ順序がそのまま更新順。地雷だけは当たり判定を伴うので別扱い。
        this._updateAndPrune(this.projectiles);
        this._updateAndPrune(this.particles);
        this._updateAndPrune(this.smokeScreens);
        this._updateLandmines();
        // バリアは弾の吸収を伴うので、弾の更新のあと・アイテムの前に置く
        for (const barrier of this.barriers) barrier.update();
        this._updateBarrierSound();
        this._updateElectricFloors();
        this._updateAndPrune(this.pickups);
        this._updateAutoAim();
        this._updateOverdrive();
        this.env.update();
        this.map.update();
        // 3面の町（弾の当たり・落ちる破片・粒）。地形の更新のあと、敵の更新の前
        if (this.map.town) this.map.town.update(this);
        this._updateAndPrune(this.enemies);
        // Orb は機体が動いた後に動かして押し・当たりを解き、自機の弾が敵に当たる（collisionManager）前に弾を止める
        updateOrbs(this);
        this._updateEnemyHoverSound();
        this._checkMissionClear();
        this.collisionManager.update();
        // 格納塔は敵との当たり判定（collisionManager）の後に弾を見る。敵と重なっているとき、
        // 手前に描かれる敵に先に当てる（ユーザー指定）。敵に当たった弾は exploded / alive が落ちて塔には届かない。
        // 壊れて出た中身は次の tick から落下・拾得が回る。壊れた塔は配列から外す
        this._updateAndPrune(this.storageTowers);
        this._updateProximityAlert();
    },

    // --- Render interpolation (see utils/renderInterp.js) -------------------

    /** Run fn over every entity that moves each tick and is drawn in the world. */
    _forEachMovingEntity(fn) {
        if (this.player) fn(this.player);
        if (this.carrier) fn(this.carrier);
        for (const e of this.enemies) fn(e);
        for (const p of this.projectiles) fn(p);
        for (const b of this.enemyBullets) fn(b);
        for (const k of this.pickups) fn(k);
        // 格納塔。ふだんは動かないが、足場の床を撃ち抜かれると落ちる
        for (const t of this.storageTowers) fn(t);
        for (const o of this.orbs || []) fn(o);
        // 3面の町の落ちる破片。補間しないと、カメラに対してかくついて落ちる
        if (this.map && this.map.town) for (const p of this.map.town.falling) fn(p);
    },

    /** Record pre-tick positions so draw() can interpolate towards the new ones. */
    _snapshotPrevPositions() {
        this._forEachMovingEntity(snapshotEntity);
    },

    /** Shift entities to their interpolated draw positions (restore after drawing). */
    _applyRenderInterpolation(alpha) {
        this._forEachMovingEntity((e) => interpolateEntity(e, alpha));
    },

    _restoreRenderInterpolation() {
        this._forEachMovingEntity(restoreEntity);
    },

    _updateMiniMap() {
        if (this.input.isKeyPressed('KeyR')) this.showMiniMap = !this.showMiniMap;
        // Tab で置き場所を左上→右上→左下→右下と回す（自動で隅を選ぶ作りを撤去した代わり。
        // 経緯は Constants.js の MINIMAP_CORNER_ORDER）。
        // 閉じているときに押したら開く。見えないまま隅だけ変わっても、押した手応えが無い。
        // キーは最初 Shift+R の案だったが、Shift は単独で「短押し＝ロック／長押し＝
        // Auto Aim」を持っていて、R と組むとロックが道連れになるので Tab にした
        // （Tab は Input.js でブラウザのフォーカス移動を既に止めてあり、他の用途も無い）
        if (this.input.isKeyPressed('Tab')) {
            this.settings = { ...this.settings, miniMapCorner: nextMiniMapCorner(this.settings?.miniMapCorner) };
            this.showMiniMap = true;
            this._saveSettings();
        }

        const fadeSpeed = 0.08;
        this.miniMapAlpha = this.showMiniMap
            ? Math.min(1.0, this.miniMapAlpha + fadeSpeed)
            : Math.max(0, this.miniMapAlpha - fadeSpeed);
    },

    /**
     * 自機・母艦の破壊演出のホールドを進める。
     * ホールド中はリスポーンもゲームオーバー遷移もしない（_updatePlayer /
     * _updateCarrier がそれを見て待つ）。明けた tick で通常の後始末が走る。
     * シミュレーション自体は止めないので、破片や爆発はその間も動き続ける。
     */
    _updateDeathHold() {
        this.deathHold.tick();

        if (this.deathHold.active) return;

        // ホールドが明けた（あるいは最初から無い）ので、死んだままの対象を後始末する。
        // 母艦を先に見るのは、自機のリスポーン先が母艦だから。
        if (this.carrier && !this.carrier.alive) {
            if (this.carrier.lives > 0) this.stateManager.respawnCarrier();
            else this._triggerGameOver();
        }
        if (this.player && !this.player.alive) {
            if (this.player.lives > 0) this.stateManager.respawnPlayer();
            else this._triggerGameOver();
        }
    },

    /** 自機・母艦が壊れた最初の tick でホールドを立てる。 */
    _beginDeathHoldIfDestroyed(entity) {
        if (!entity || entity.alive || this.deathHold.active) return;
        this.deathHold.begin(
            entity.x + entity.width / 2,
            entity.y + entity.height / 2,
        );
    },

    _updateCarrier() {
        if (!this.carrier) return;
        this.carrier.update();
        this._updateCarrierEngineSound();
        this._beginDeathHoldIfDestroyed(this.carrier);
    },

    /**
     * いま映っている範囲。音量の判定に使う。
     * 左右の振り分けと同じくカメラ基準にして、見えているものと聞こえるものを
     * 一致させる。
     * @returns {{cx:number, cy:number, halfW:number, halfH:number}}
     */
    _viewRect() {
        const halfW = this.canvas.width / 2;
        const halfH = this.canvas.height / 2;
        return { cx: this.camera.x + halfW, cy: this.camera.y + halfH, halfW, halfH };
    },

    /**
     * 電流の床。放電が始まる瞬間にだけ音を出す（連続音にすると床の本数ぶん騒がしくなる）。
     * 7面には十数本あるので、画面から1画面以上離れたもの（音量 0）は鳴らさない。
     */
    _updateElectricFloors() {
        if (this.electricFloors.length === 0) return;
        const view = this._viewRect();
        for (const floor of this.electricFloors) {
            floor.update();
            if (!floor.justFired) continue;
            const volume = positionalVolume(floor.x + floor.width / 2, floor.y, view);
            if (volume > 0) floor.playZap(volume);
        }
    },

    _updatePlayer() {
        if (!this.player) return;
        this.player.update();
        this._beginDeathHoldIfDestroyed(this.player);
    },

    _updateCamera() {
        // 破壊演出中は撃破地点に留まる（リスポーン先へ視点が飛ばない）
        if (this.deathHold.active) {
            this.camera.follow(this.deathHold.focus);
        } else if (this.player && !this.player.docked && this.player.alive) {
            this.camera.follow(this.player);
        } else if (this.carrier && this.carrier.alive) {
            this.camera.follow(this.carrier);
        }
        this.camera.update();
        // 見えている位置と聞こえる向きを合わせる。カメラはマップ端で
        // クランプされるので、自機ではなく画面中心を基準にする。
        audioManager.setListenerView(this._viewRect());
    },

    /**
     * 配列の中身を update() して、死んだものを取り除く。
     *
     * 弾・パーティクル・煙幕・アイテム・敵と、同じ形のループが7本あった。
     * 後ろから走査するのは、splice しても未処理の添字がずれないため。
     * @param {Array<{update:Function, alive:boolean}>} list
     */
    _updateAndPrune(list) {
        for (let i = list.length - 1; i >= 0; i--) {
            list[i].update();
            if (!list[i].alive) list.splice(i, 1);
        }
    },

    /**
     * オーバードライブの残り時間を1ティック減らす。
     *
     * **_simulationTick() の内側に置くのが要件。** 設定画面を開いている間に
     * 止まってほしいので（_updateAutoAim() と同じ理由。update() 直下へ出すと
     * ポーズ中も減り始める）。
     */
    _updateOverdrive() {
        const player = this.player;
        if (!player || !player.alive || player.overdriveTimer <= 0) return;
        player.overdriveTimer--;
        if (player.overdriveTimer <= 0) player.overdriveMaxTimer = 0;
    },

    // ==========================================
    // DRAW
    // ==========================================
    draw() {
        const ctx = this.ctx;

        // 面セレクトはデモ巡回に含めない（タイムアタック専用の単発画面なので、
        // DEMO_SCREEN_DRAWERS の表を通すと位置ドットが付いてアトラクトの一部に見えてしまう）
        if (this.gameState === 'stage_select') {
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            this.screenRenderer.drawStageSelect(ctx);
            return;
        }

        // Full-screen states — skip world rendering.
        // どの画面も「専用の描画 → 位置ドット → 終わり」で同じなので、
        // 違いのある1行だけを DEMO_SCREEN_DRAWERS の表に置く。
        const drawDemoScreen = DEMO_SCREEN_DRAWERS[this.gameState];
        if (drawDemoScreen) {
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            drawDemoScreen(this, ctx);
            this.screenRenderer.drawDemoCycleDots(ctx, this._demoCycleIndex(), this._availableDemoStates().length);
            return;
        }

        // 設定画面は背後を残して重ねる。プレイ中なら止まった戦場の上、
        // タイトルなら（上の表で描かれた）タイトル画面の上に出る
        if (this.gameState === 'settings' && this.settingsReturnTo !== 'playing') {
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            this.screenRenderer.drawTitleScreen(ctx);
            this.screenRenderer.drawSettings(ctx, this._settingsViewState());
            return;
        }

        // ワールド描画は遠景（または COLOR_CAVE_BG）が画面全体を不透明に塗るため、先頭の黒クリアを省く
        this._drawWorld(ctx);
        // 環境の画面描画（霧の層・降雪）。ワールドの上、HUD の下
        this.env.drawOverlay(ctx);
        // HoverAttack2026: シネマティックビネット・環境トーン・被弾／OD エッジ発光
        if (this.postFx) this.postFx.draw(ctx, this);
        this.hud.draw(ctx);
        this.crosshair.draw(ctx);
        this._drawOverlays(ctx);
        // 母艦の方向矢印はミニマップより上の面に描く。HUD.draw() の中に
        // あるとミニマップに隠れてしまうため、ミニマップ(_drawOverlays)より
        // 後に呼ぶ（ユーザー要望: 矢印はミニマップより手前に見えてほしい）。
        this.hud.drawCarrierArrow(ctx);

        if (this.gameState === 'settings') {
            this.screenRenderer.drawSettings(ctx, this._settingsViewState());
        }
    },

    _drawWorld(ctx) {
        const alpha = (this.gameState === 'playing') ? this.simAlpha : 1;
        const camX = this.camera.renderX(alpha);
        const camY = this.camera.renderY(alpha);

        this._applyRenderInterpolation(alpha);

        ctx.save();
        ctx.translate(-camX, -camY);

        // 遠景(洞窟)を視差付きで転送。前景の空タイルは透明なのでここが透けて見える。
        if (this.map.backdrop) {
            this.map.backdrop.draw(ctx, camX, camY);
        } else {
            ctx.fillStyle = COLOR_CAVE_BG;
            ctx.fillRect(camX, camY, this.canvas.width, this.canvas.height);
        }

        // HoverAttack2026: 遠景と地形のあいだにボリューメトリック光筋と視差ダストを重ねる（全7ステージ別テーマ対応）
        if (this.lighting) {
            const backdropKind = (this.map.backdrop && (this.map.backdrop.theme || this.map.backdrop.backdrop)) || 'cave';
            this.lighting.drawAtmosphere(ctx, camX, camY, this.canvas.width, this.canvas.height, backdropKind);
        }

        // 環境の「岩の奥」の描画（雪）。遠景の上、地形の下＝空洞の向こうで降っている
        this.env.drawBehindTerrain(ctx, camX, camY);

        this.map.draw(ctx);
        // Orb は地形の上、機体の下（機体が Orb の前に立って押す絵になる）
        for (const orb of this.orbs || []) {
            if (isInView(orb, this.camera, this.canvas, VIEW_CULL_MARGIN)) orb.draw(ctx);
        }
        // ダメージバーは描く相手をここに集めて、町・パーティクル・水を描いたあとにまとめて描く（最前面。
        // 町を前景にしたら建物の陰でバーまで隠れたため、ユーザー指定 2026-11-06）。煙幕だけはバーより上（隠すのが仕事）
        const hpBars = [];
        // 格納塔は地形の直後・自機より奥に描く。自機は塔を通り抜けられるので、手前に描くと重なっている間
        // 自機が塔の陰に隠れる（最終レビューの指摘）。中身のアイテムもこれより後に描くので隠れない。
        // ダメージバーはバリアのユニットと同じく、削れたら出す（壊せる的だと分かるように）
        for (const tower of this.storageTowers) {
            if (!isInView(tower, this.camera, this.canvas, VIEW_CULL_MARGIN)) continue;
            tower.draw(ctx);
            hpBars.push(tower);
        }
        if (this.carrier) this.carrier.draw(ctx);
        if (this.player) this.player.draw(ctx);

        for (const proj of this.projectiles) {
            if (isInView(proj, this.camera, this.canvas, VIEW_CULL_MARGIN)) proj.draw(ctx);
        }
        for (const mine of this.landmines) {
            if (!isInView(mine, this.camera, this.canvas, VIEW_CULL_MARGIN)) continue;
            mine.draw(ctx);
        }
        for (const barrier of this.barriers) {
            if (!isInView(barrier.fieldRect, this.camera, this.canvas, VIEW_CULL_MARGIN)) continue;
            barrier.draw(ctx);
            // ユニットは他の敵と同じダメージバーを出す。**壊せる的だと分からないと
            // 撃ってもらえない**（実機の指摘）。ユニットが hp/maxHp/alive と矩形を
            // 1つのオブジェクトで持っているので、敵と同じ関数がそのまま使える
            hpBars.push(barrier.units.top, barrier.units.bottom);
        }
        for (const floor of this.electricFloors) {
            if (!isInView(floor.rect, this.camera, this.canvas, VIEW_CULL_MARGIN)) continue;
            floor.draw(ctx);
        }
        // 重なったときは後から出たものが手前（種類ごとの配列だった頃は種類の順だった）
        for (const item of this.pickups) item.draw(ctx);

        // グレネード軌道プレビュー描画（長押し中）
        if (this.grenadeTrajectory) {
            this._drawGrenadeTrajectory(ctx, this.grenadeTrajectory);
        }

        // HP bars for player and carrier
        hpBars.push(this.player, this.carrier);

        // Enemies and their HP bars
        for (const enemy of this.enemies) {
            // 画面に掛かっていない敵は描かない。実測(2026-08-16)で敵は平均100体
            // いるのに画面内は16%だけで、**1体あたりの ctx 呼び出しが 23.0 → 1.1**
            // （フレーム合計 1886 → 108）になった。
            // **更新は間引かない**（画面外でも巡回や帰還を続ける必要がある）ので、
            // ここで飛ばしても挙動は一切変わらない。敵6クラスの draw() に
            // 描画以外の副作用が無いことは確認済み
            if (!isInView(enemy, this.camera, this.canvas, VIEW_CULL_MARGIN)) continue;
            enemy.draw(ctx);
            // 敵基地にはダメージバーを出さない（a96e7e2 からの決まり）。地雷は game.landmines にあって
            // ここ（game.enemies）には来ない（以前あった 'Landmine' の判定は一度も効いていなかったので消した）
            if (enemy.alive && !enemy.isBase) {
                hpBars.push(enemy);
            }
        }

        for (const bullet of this.enemyBullets) {
            // 長尺ビーム（レーザー・反射ビーム）や経路表示を持つ巡航ミサイルは、
            // 本体が画面外でも線分・軌道が画面を横切るのでカリングしない
            if (bullet.isBaseLaser || bullet.isReflectBeam || bullet.isCruiseMissile
                || isInView(bullet, this.camera, this.canvas, VIEW_CULL_MARGIN)) {
                bullet.draw(ctx);
            }
        }
        if (this.flag) this.flag.draw(ctx);

        // 3〜5面の町並み（建物・植物・雪の木・つらら）は機体と弾より手前＝前景。建物に入ると陰に隠れる
        // （重なる建物が外からの弾を止める当たり判定に、見た目を揃えた）。機体が重なる建物は Town が丸ごと
        // 薄くする。そのあと建物の矩形の範囲だけ地形を重ね直して、土台・つららの根元を岩の縁の奥に戻す
        if (this.map.town) {
            const view = { x: camX, y: camY, w: this.canvas.width, h: this.canvas.height };
            this.map.town.draw(ctx, view);
            this.map.drawTerrainOver(ctx, this.map.town.visibleRects(view));
        }
        // パーティクル（爆発・破片・煙）は町より手前。建物の壁で起きた爆発が建物に隠れないように
        // （町を前景にする前は弾の直後に描いていた。敵より手前になったのはこの移動の副作用）
        for (const particle of this.particles) {
            // 広域演出（DestructionFinale 等・maxRadius 持ち）や座標を持たない補助オブジェクト以外は画面外を省く
            if (particle.x === undefined || particle.maxRadius !== undefined
                || isInView(particle, this.camera, this.canvas, VIEW_CULL_MARGIN)) {
                particle.draw(ctx);
            }
        }

        // 環境のワールド描画（水の塗りと水面）。機体と弾の上、煙幕の下。
        // パーティクルの後に描くのは、水中の爆発や破片にも水の色をかぶせたいから
        // （設計書は「パーティクルの前」と書いたが、こちらのほうが読める）
        this.env.drawOverWorld(ctx, camX, camY);

        // 巡航ミサイルの発射予告ルート。基地本体が画面外でカリングされていてもルートは
        // 自機・母艦側へ伸びてくるため、敵ループとは独立して前景・水の上へ重ねて描く
        if (this.base && this.base.alive && typeof this.base.drawWarningPath === 'function') {
            this.base.drawWarningPath(ctx);
        }

        // HoverAttack2026: 発光体のリアルタイム加算ブルーム（地形・機体・水の上、HPバーの下）
        if (this.lighting) this.lighting.drawBloom(ctx, this);

        // ダメージバー（最前面。上の hpBars の説明）。水の色もかぶらない
        for (const e of hpBars) this._drawHpBarIfDamaged(ctx, e);

        // 煙は敵とHPバーの上に重ねる（隠すのが仕事なので最後に描く）
        for (const screen of this.smokeScreens) screen.draw(ctx);

        ctx.restore();

        this._restoreRenderInterpolation();
    },

    _drawOverlays(ctx) {
        if (this.gameState === 'gameover') {
            this.screenRenderer.drawGameOver(ctx);
        } else if (this.gameState === 'game_clear') {
            this.screenRenderer.drawGameClear(ctx);
        } else if (this.gameState === 'mission_clear') {
            this.screenRenderer.drawMissionClear(ctx);
        } else if (this.gameState === 'ranking_entry') {
            this.screenRenderer.drawRankingEntry(ctx, this.playerNameInput, this.score);
        } else if (this.showMiniMap || this.miniMapAlpha > 0) {
            this.screenRenderer.drawMiniMap(ctx);
        }
    },

    // ==========================================
    // HELPERS
    // ==========================================

    /**
     * Advance the clear-bonus count-up animation by one frame (time bonus, then stage-7 life bonus).
     * @param {boolean} resetTimerOnComplete - If true, resets stateTimer when done (used by game_clear).
     * @returns {boolean} true while the slot is still running (caller should return early).
     */
    _updateTimeBonusSlot(resetTimerOnComplete) {
        if (!this.slotRunning) return false;

        const targetLife = this.targetLifeBonus || 0;
        const currentLife = this.currentLifeBonus || 0;

        if (this.currentTimeBonus < this.targetTimeBonus) {
            const step = Math.max(Math.ceil((this.targetTimeBonus - this.currentTimeBonus) * 0.1), 10);
            const increase = Math.min(step, this.targetTimeBonus - this.currentTimeBonus);
            this.currentTimeBonus += increase;
            this.score += increase;
            if (this.currentTimeBonus >= this.targetTimeBonus) {
                this.currentTimeBonus = this.targetTimeBonus;
                if (currentLife >= targetLife) {
                    this.slotRunning = false;
                    if (resetTimerOnComplete) this.stateTimer = 0;
                }
            }
        } else if (currentLife < targetLife) {
            const step = Math.max(Math.ceil((targetLife - currentLife) * 0.1), 10);
            const increase = Math.min(step, targetLife - currentLife);
            this.currentLifeBonus = currentLife + increase;
            this.score += increase;
            if (this.currentLifeBonus >= targetLife) {
                this.currentLifeBonus = targetLife;
                this.slotRunning = false;
                if (resetTimerOnComplete) this.stateTimer = 0;
            }
        } else {
            this.slotRunning = false;
            if (resetTimerOnComplete) this.stateTimer = 0;
        }

        return true;
    },

    /** Returns true if Enter or a mouse click was pressed this frame (game-start input) */
    _anyKeyOrClick() {
        return this.input.isKeyPressed('Enter')
            || this.input.isLeftClickPressed()
            || this.input.isRightClickPressed();
    },

    /** Add points to the score */
    addScore(points) {
        this.score += points;
    },

    /**
     * Live time bonus for the current stage: the amount you'd be awarded if you
     * captured the flag right now. Decays as missionTimer grows (to 0). `max` is
     * the value at 0 elapsed, used by the HUD to colour the readout by remaining %.
     */
    liveTimeBonus() {
        if (!this.map) return { current: 0, max: 0 };
        const totalTiles = this.map.cols * this.map.rows;
        const max = Math.floor(totalTiles / 100) * 100 * TIME_BONUS_BASE_MULT;
        const current = computeTimeBonus({
            totalTiles,
            elapsedMs: this.missionTimer,
            decayPerSec: MODES[this.mode].timeBonusDecay,
        });
        return { current, max };
    },

    /** Transition to game over state (idempotent) */
    _triggerGameOver() {
        if (this.gameState === 'gameover' || this.gameState === 'game_clear') return;
        this.gameState = 'gameover';
        this.stateTimer = 0;
        audioManager.stopBGM();
        // 戦闘の音を引いてから曲を鳴らす。ホバー音やエンジン音が残っていると
        // 終わった感じにならない。曲はフェード段を通らないので消えない。
        audioManager.fadeOutSe();
        audioManager.playGameOver();
    },

    // ==========================================
    // GAME LOOP
    // ==========================================

    loop(timestamp) {
        let deltaTime = timestamp - this.lastTime;
        this.lastTime = timestamp;

        // Cap deltaTime to prevent spiral-of-death when tab was hidden
        if (deltaTime > 50) deltaTime = 50;

        this.update(deltaTime);
        this.draw();
        // draw() は画面ごとに早期 return するので、その外側で最後に重ねる
        // -/+ が動かすのは全体音量なので、HUD もそれを映す
        this.screenRenderer.drawVolumeIndicator(
            this.ctx, this.settings ? this.settings.masterVolume : 1, this.volumeHudTimer,
        );

        this.input.endFrame();
        requestAnimationFrame(this._boundLoop || (this._boundLoop = this.loop.bind(this)));
    }
};

// ============================================
// Mixins
// ============================================
//
// 画面フローなど、ループ本体と関係のないメソッド群は別ファイルに分けて
// ここで `Game` に混ぜている。`this` の意味は変わらないので、
// `Game._updateSettings.call(fakeGame)` というテストの呼び方もそのまま通る。
Object.assign(Game, SettingsFlow, AttractFlow, OnlineFlow, CombatActions, SpawnEffects, AutoAim, LoopSounds, Alerts,
    Landmines, MissionClear, EnemyHealthBar);

// ============================================
// Start (ES modules are deferred, DOM is ready)
// ============================================
// Guarded so this module can be imported in a DOM-less test environment
// (e.g. `node --test`) purely to unit-test plain methods on `Game`.
if (typeof document !== 'undefined') {
    Game.init();
}

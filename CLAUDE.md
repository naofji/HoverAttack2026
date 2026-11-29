# Hover Attack Web

バニラ ES modules ＋ canvas の 2D アクションゲーム。ビルド工程なし、依存パッケージなし。
`index.html` が `src/js/main.js` を `<script type="module">` で読むだけで動く。

```bash
npm test                              # node --test。全テスト（約3500件、30秒ほど）
npm test -- tests/xxx.test.js         # 1ファイルだけ
```

**実機での見た目・音の確認は必ずユーザーが行う。** ローカルサーバーはユーザーが IDE 側で常時立てているので、こちらでは起動しない。引き渡すときは確認ポイントと調整用の定数の対応表を示し、**ハードリロード（Cmd+Shift+R）が要ることだけ伝える**（`index.html` が `main.js?v=1.0` とクエリでキャッシュを効かせているため、忘れると「効いていない」と誤解される）。

---

## 追加する前に、まず既存の共通機構を見ること

この設計の要点は「機体ごと・武器ごとの違いは**表の1行**に出て、手順は1本しかない」という形にまとめてあることにある。新しい要素を足すとき、**まずその表に行を足せないか**を確かめる。手書きのコードを増やすのは、表では表現できないと確かめてから。

| 足したいもの | 行き先 | 手順を書いているところ |
|---|---|---|
| 効果音（単発） | `src/js/audio/weaponSounds.js` の `WEAPON_SOUNDS` に1行 | `renderWeaponSound()` |
| 効果音（鳴り続けるループ） | `src/js/audio/sounds/loopSounds.js` に `this._loopSound(key, {build, tune})` で | 同ファイル |
| 効果音（表に載らない単発） | 系統に合う `src/js/audio/sounds/` のファイル。**`AudioManager.js` 本体には書かない** | 各ファイルの冒頭 |
| 機体の破壊演出 | `src/js/entities/destruction.js` の `DESTRUCTION_PROFILES` に1行 | `playDestruction()` |
| 破壊時の破片パーツ | `src/js/entities/debris/` に `xxxParts.js` ＋ `DEBRIS_SPECS` に1行 | `buildDebris()` |
| 敵アタッカーの型 | `Constants.js` の `ENEMY_ATTACKER_TYPES` に1行 ＋ 脚を変えるなら `entities/attacker/legs.js` の `LEG_STYLES` | `EnemyAttacker.js` の `update()` |
| 壊せる背景の植物の種類（4面） | `src/js/world/town/plants.js` に build 関数 ＋ `generatePlants.js` の置き方（燃えず誘爆しない。`soft: true` で崩壊の演出なし） | `Town.js`（町と同じ仕組み） |
| 壊せる背景の木の種類（5面の雪の木） | `src/js/world/town/snowTrees.js` に build 関数 ＋ `generateSnowTrees.js` の置き方、色は `palette.js` の `SNOWTREE_COLORS`（燃えず誘爆しない。雪は岩より明るく、地形の雪のふちより暗い） | `Town.js`（4面の植物と同じ。置けるかの判定は `placer.js` を共有） |
| 壊せる背景の「もろい」建物（5面のつらら） | `src/js/world/town/icicles.js` に build 関数 ＋ `generateIcicles.js` の置き方、色は `palette.js` の `ICICLE_COLORS`（`brittle: true` の設計図は当たると欠けずに震え、全体が `IcicleFall` になって落ちて機体にダメージ） | `Town.js` の層（`townIcicles.js` の `_shake` / `_updateShaking`、`townFalling.js` の `_fallImpact`） |
| 壊せる背景の工場・基地（6面） | 絵柄は `src/js/world/town/themes.js` の `FACTORY_THEME` の1行（床・壁・天井・爆発物の build 関数）。絵は `factory.js`（工場 F）と `militaryBase.js`（基地 B。7面の `fortressBase.js` と同じ形の部品は `baseParts.js` に色を渡して使う）、色は `palette.js` の `FACTORY_COLORS`。置き方は3面と共用（`generate.js` は表を引くだけ。3面の行は `TOWN_THEME`）。描くだけの部品を鉄として数えるには `shapes.js` の `rectWithLoose(MAT_METAL)`（木にすると燃える） | `Town.js` の層（金属の焼けた縁は `metalHeat` ＝ `townDamage.js` の `_heat` / `_updateHeat`、冷める速さは `FACTORY_HEAT_COOL`） |
| 画面（新しい1画面） | `src/js/ui/screens/` に1ファイル ＋ `ScreenRenderer.js` 末尾の `Object.assign` に1語。更新側は `src/js/ui/flows/` | `ScreenRenderer.js` の Mixins 節 |
| 画面の色・文字サイズ | `src/js/ui/theme.js` の `UI` | `ui/screens/` の各ファイル |
| 画面のパネル寸法・表の列 | `src/js/ui/screens/layout.js` | 同ファイルのコメント |
| 何面から出るか（敵・基地の武器・砲台の連射など） | `Constants.js` の `*_MISSION`（missionsCompleted の値。0 = 1面）、アタッカーの型は `ENEMY_ATTACKER_TYPES` の `firstMission` 列。面の数は `STAGE_COUNT` | 各機能の側（数字を直に書かない） |
| 調整用の数値 | 系統が合う `src/js/constants/*.js`（新しい系統のファイルを作ったら `utils/Constants.js` に `export *` を1行） | 使う側は `utils/Constants.js` から import |

`Constants.js` はゲームバランスと演出の数値の唯一の置き場（入口）。中身は `src/js/constants/` に系統ごと（core / player / attackers / enemies / base / stages / fortress / water / environment / effects / audio / ui / town / stageProps）に分けてあり、入口が全部を再 export する。**使う側は必ず `utils/Constants.js` から import する**（`constants/` を直接読まない）。マジックナンバーを実装側に直書きしない（描画専用のパラメータだけは例外的に各ファイルのモジュールスコープに置いている。例: `entities/attacker/legs.js` の `LEG_STYLES`）。

### 音を足すとき

音は**すべて Web Audio の手続き合成**。オーディオファイル（wav/mp3）は1つも持っていないし、足さない（BGM の mp3 だけは別扱い）。

- **`src/js/audio/weaponSounds.js` の `renderWeaponSound()` と `tests/helpers/weapon-render.js` の `renderWeaponProfile()` は同じ音を出す対。** 前者は WebAudio、後者は node で測定するためのオフライン再現。**片方だけ変えない。** 時間設計など両方が要るロジックは純粋関数に切り出して共有する（例: `voiceBreakpoints()`）。
- **音作りを変えたら A特性で音量を実測する。** `tests/helpers/dsp.js` の `transientLevel` / `aWeightedRms` を使い、既存の音との相対 dB をテストで縛る。これは実際に無音バグを出したことがあるためのルール（敵ホバー音を狭帯域バンドパスに替えて、帯域で捨てられるエネルギーを補正し忘れ、聞こえない音になった）。
- 部品表の中身・試聴用の書き出し・`AudioManager` の系統分け・グラフ diff・se-bus の見張りは `src/js/audio/CLAUDE.md`（`audio/` 配下を触ると読み込まれる）。

---

## 全体の構造

- `main.js` — `Game` オブジェクト。ループ、状態遷移、毎フレームの世界の更新、描画の呼び出し順。**約1000行。ここに書き足す前に、下の mixin か systems/ か utils/ に置けないか考えること。**
  - **`Game` はクラスではなくオブジェクトリテラルで、大きな機能群は別ファイルの同じ形のリテラルを `Object.assign(Game, ...)` で混ぜている**（`main.js` 末尾の Mixins 節）。`this` の意味は変わらないので、テストの `Game._updateSettings.call(fakeGame)` という呼び方がそのまま通る。**新しい mixin を足すときも「`game` を第一引数に取る関数」にはしないこと** — テスト28ファイルの呼び方を全部変えることになる。
  - 現在の mixin: `ui/flows/settingsFlow.js`（設定画面）、`ui/flows/attractFlow.js`（タイトル・デモループ・面セレクト）、`systems/OnlineFlow.js`（ランキングの取得/送信/名前入力）、`systems/CombatActions.js`（ドッキング・射撃・グレネード軌道）、`systems/SpawnEffects.js`（爆発・破片・煙幕の生成）、`systems/AutoAim.js`（Auto Aim の残り時間・解除・ロック対象・偏差の着弾予定地点）、`systems/LoopSounds.js`（敵のホバー音・バリアの唸り・母艦のエンジン音の更新役）、`systems/Alerts.js`（母艦の接近警報・敵基地の緊急防衛の入口）、`systems/Landmines.js`（地雷を踏む・自機の弾で誘爆）、`systems/MissionClear.js`（フラッグを立てる・取ったら面の結果を記録）、`ui/enemyHealthBar.js`（敵のダメージバー1本の絵）。mixin どうしの名前の重なりは `tests/game-mixins.test.js` が縛っている（本体のリテラルとの重なりは縛れないので、移したら本体から消すこと）
- `entities/` — 自機・敵・弾・アイテム。それぞれ `update()` と `draw(ctx)` を持つ
  - `entities/attacker/` — `EnemyAttacker` を層で分けたもの（`movement` / `combat` / `collision` / `draw` / `legs`）。`ScreenRenderer` と同じ `Object.assign(EnemyAttacker.prototype, ...)` 方式。**`EnemyAttacker.js` 本体に残っているのは `constructor` と `update()`（どの順で何を呼ぶかの唯一の記述）と破壊まわりだけ**なので、挙動を足すときはまず層のどれかに置けないか見る
  - `entities/spider/` — `EnemySpider`（6・7面）を層で分けたもの（`crawl` 面を這う / `air` 跳ぶ・落ちる・糸 / `combat` 撃つ / `draw`）。本体は `constructor`・`update()`・被弾と破壊だけ。名前の重なりは `tests/spider-mixins.test.js`、挙動は `node tools/trace-spiders.mjs` の指紋（5シード×6・7面）で前後を比べる
  - `entities/turret/draw.js` — 砲台の描画（台座・砲身・ビーム砲のランプと充填の輪）。`entities/base/draw.js`（敵基地）と同じ `Object.assign(EnemyTurret.prototype, ...)` 方式。砲身の寸法 `BARREL_*` は砲口の位置も使うので、ここから本体へ export している
  - `entities/player/draw.js` — 自機の描画（胴体・脚の関節・武装・噴射・オーバードライブの光・1UP）。同じ `Object.assign(Player.prototype, ...)` 方式。脚の関節（`_legJoints` / `_collectLegPoses`）と `_aimAngle` は破片生成も読むので、見た目を変えると破片も変わる。名前の重なりは `tests/player-mixins.test.js` が縛っている
  - `entities/slopeBody.js`（坂）と `entities/walkerBody.js`（1段の乗り上げ・壁への吸着・着地と天井・足元の探り）は**自機と敵アタッカーの共通部品**（ホバー中に地表・水面で舞う粉雪と水滴、水中の噴射の泡の `entities/hoverMist.js` も同じ。敵だけ画面外で撒かないのは prototype の `hoverMistOnScreenOnly`）。片方だけ直して食い違わないよう、地形の解き方はここに1つだけ置く。機体ごとの反応（自機のスタン・天井でホバー許可、アタッカーの跳ぶ・折り返す）は呼ぶ側に残す。触ったら `node tools/trace-walkers.mjs` の指紋（3シード×7面で機体を走らせた状態）で前後を比べる
- `systems/` — 衝突、スポーン、ゲーム状態、ランキング（ローカル／オンライン）
- `world/` — マップ生成と描画、カメラ、洞窟の遠景
  - `world/Map.js` も層で分けてある（`EnemyAttacker` と同じ `Object.assign(Map.prototype, ...)` 方式）。**本体に残っているのは `constructor` と `_generate()`（生成の手順＝`game.rng` を引く順の唯一の記述）、破壊（`damageBlock` / `destroyArea` / `invalidateTileRegion`）、水を進める `update()`、`pixelToTile` だけ。** 描画は `mapRender.js`、ミニマップは `mapMiniMap.js`、水の問い合わせは `mapWater.js`、形・当たりは `mapShapes.js`、生成の各段は `mapgen/`（`carve` / `features` / `spawns`）。mixin どうしで名前が重なると黙って上書きされるので `tests/map-mixins.test.js` が縛っている。生成まわりを動かしたら `node tools/trace-map.mjs` の指紋で前後を比べる
  - `world/town/Town.js`（3〜7面の壊せる背景）も同じ形。本体は `constructor`・`update()`（進める順の唯一の記述）・`draw()` だけで、`townQuery` / `townDamage` / `townProjectiles` / `townFalling` / `townIcicles` / `townEffects` の層に分けてある。名前の重なりは `tests/town-mixins.test.js` が縛っている。触ったら `node tools/trace-town.mjs` の指紋（5シード×3〜7面を台本どおりに壊して 600 フレーム）で前後を比べる（`--coverage` で面ごとに台本が通らなかったメソッドも出る）
- `ui/` — HUD、照準、各画面。**画面は「更新」と「描画」で置き場が分かれている** — `ui/flows/` が更新側（どのキーで何が起きるか）、`ui/screens/` が描画側
  - `ScreenRenderer.js` は約170行まで減っていて、**画面をまたぐ共通部品だけ**が残っている（`_drawStartHint` の点滅ヒント、`_metallicText` の見出し文字、`drawDemoCycleDots`、`drawVolumeIndicator`）。ここも `Object.assign(ScreenRenderer.prototype, ...)` で `ui/screens/` の各画面を混ぜる形（`Game` の mixin と同じ理由・同じ作り）。**画面を1つ足すときは `ui/screens/` にファイルを作って末尾の Object.assign に足す。`ScreenRenderer.js` 本体には書かない。**
  - `ui/HUD.js` も同じ形で、本体は `constructor`・`draw()`（重ねる順の唯一の記述）・`drawCarrierArrow()` と、ミニマップも読む `carrierArrowScreenPos()` だけ。各ゾーンと警報は `ui/hud/`（`alerts` / `weapons` / `units` / `status`）、寸法と色は `ui/hud/layout.js`（実機で詰めた値なので理由のコメントを読んでから動かす）。名前の重なりは `tests/hud-mixins.test.js` が縛っている
  - パネルの寸法とランキング表の列座標は `ui/screens/layout.js`。**実機で見て決めた値なので、動かす前にあそこのコメントを読むこと**
- `utils/` — 純ロジック。いちばん下の層で、`constants/` と `utils/` 自身しか import しない（`tests/utils-layering.test.js` が縛っている。面の環境の物理係数 `motionFor` などは `utils/motion.js` にあり、`world/StageEnvironment.js` が再 export する）。**テストが書きやすいものは積極的にここへ切り出す**（`scoring` / `modes` / `timestep` / `aimLead` / `mgReload` / `geo` など、いずれも `node --test` で直接テストされている）
- `audio/` — 上記のとおり
- `gas/` — オンラインランキングの Google Apps Script。**変更したらユーザーが手動で再デプロイする必要がある**

### 時間の扱い（触る前に必ず読む）

物理は**フレーム単位**（`x += vx`）で deltaTime に依存しない。実時間との橋渡しは `utils/timestep.js` の固定タイムステップ・アキュムレータが独占していて、`main.js` が実経過ミリ秒に `gameSpeed` を掛けて渡す。

- モード: normal = 0.8x、newtype = 1.0x（`utils/modes.js`）
- **タイマーは実時間で進む**（モードで時計は遅くならない）。ドック補給のように「実時間で何秒」を守りたい処理は `1 / gameSpeed` でスケールする
- 描画は `utils/renderInterp.js` で補間する。描画フレームレートはゲーム速度に影響しない

### 週次の決定性

同じ ISO 週なら全員が同じステージを遊ぶ（`utils/WeekSeed.js` ＋ `SeededRNG`）。**マップ生成の途中で `game.rng` を余分に消費すると敵の構成が変わって、この保証が壊れる。** 生成中に乱数が要るものは派生ストリームを作って渡すこと（`CaveBackdrop` がその例）。回帰テストあり（`tests/MapDeterminism.test.js`）。

---

## テストの流儀

- ランナーは `node --test`。DOM も AudioContext も無い。
- 音を鳴らそうとして落ちないよう、`AudioManager` は `available` で環境を見て黙る。**新しい `play*` / `start*` / `stop*` メソッドは、引数なしで呼んでも例外を投げないこと**（`tests/audio-manager.test.js` が全メソッドを総当たりで呼ぶ）。
- テスト用の共有ヘルパーは `tests/helpers/`:
  - `fake-ctx.js` — canvas 2D の呼び出しとプロパティ代入を記録する偽 ctx（描画の幾何を検証する）
  - `fake-audio-ctx.js` — 偽 AudioContext と、それを `audioManager` に差し込んで必ず戻す `withCtx()`
  - `dsp.js` — A特性の音量測定
  - `weapon-render.js` — `WEAPON_SOUNDS` のオフライン再現
  - `enemy-world.js` — 敵のテスト用のマップ
  - `pickups.js` — `pickupsOf(game, Cls)`。落ちているアイテムは `game.pickups` 1本なので、種類で取り出す（instanceof なので `MissileKit` ならオーバードライブも入る）
- 音の呼び出しを確かめるときは `audioManager` のメソッドを差し替えて記録する（`tests/audio-wiring.test.js` の `spyAudio` が原型）。
- **ソース文字列を grep するテストは避ける。** 呼び出しが存在しても到達不能なら通ってしまう。実際にそれで抜けたバグがある。

---

## 作業の約束ごと

- **`git add -A` / `git add .` は使わない。変更したファイルを明示して add する。** `src/js/main.js` にはユーザーがデバッグ用に立てている `debugStartMission: 6` が**意図的に未コミットのまま**置かれている（本番値は 0）。一括ステージで2回巻き込んで手戻りになった。同ファイルの1行だけをコミットしたいときは `git add -p` か、自分のハンクだけのパッチを `git apply --cached` する。
- **コメントは日本語で、「なぜそうしたか」を書く。** 何をしているかはコードが語る。既存ファイルはどれも、選んだ理由・試して駄目だった案・実測値を残している。この密度に合わせる。
- 数値を決めたら、その根拠（実測値や、どの値を経て確定したか）をコメントに残す。
- バランス調整は、根本の作り直しより**低リスクな数値調整を優先する**（ユーザーの好み）。根本原因が別にあるなら、直さずともコメントか memory に残しておく。
- 設計は `docs/superpowers/specs/`、実装計画は `docs/superpowers/plans/` に日付つきで置く。

## オンラインランキングの GAS（`gas/Code.gs`）

**`clasp` で更新できる。手でエディタに貼り直さない。** HoverAttack2026 用の手順・プロジェクトID・デプロイIDは
`docs/superpowers/specs/2026-11-26-hoverattack2026-gas-setup.md` の「5」節にある（現行 HoverAttack 用の `2026-07-15-gas-setup.md` の ID へ誤って push しないこと）。

踏んだ落とし穴が2つあるので、触る前に必ずその節を読むこと。

- スクリプト側のファイル名は既定の日本語名 **`コード.js`**。リポジトリの `Code.gs` を
  そのまま push すると別ファイルが増えて**同じ関数が二重定義**になる
- **`clasp push` だけでは本番に反映されない。** `/exec` はバージョン付きデプロイを
  配信しているので `clasp create-deployment -i <デプロイID>` で差し替える。`-i` を忘れると
  新しい URL が発行され `LEADERBOARD_URL` の変更が要る

**「再デプロイした」と言われても、`clasp pull` して diff を取るまで反映を信じないこと。**
実際に、貼り直す前にデプロイだけされていて2コミットぶん古いコードが本番で動いていた
（2026-08-16）。

（Phase 2 で残っていた `StageScores` シート作成と再デプロイは 2026-08-16 に完了済み。）

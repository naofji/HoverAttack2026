# HoverAttack2026 総合設計・仕様書

日付: 2026-11-27  
対象リポジトリ / ブランチ: `proj_HoverAttack2026`（`hoverattack-2026` ブランチ、分岐元 `main` `09ac0ef`）  
関連ドキュメント: `docs/superpowers/specs/2026-11-26-hoverattack2026-gas-setup.md`（オンラインランキング専用 GAS セットアップ手順）

---

## 1. 目的と基本方針

80年代アーケード風の現行版 **HoverAttack**（`proj_HoverAttack` / `main`）を一切壊さずそのまま温存したうえで、別ワークツリー **HoverAttack2026**（`proj_HoverAttack2026` / `hoverattack-2026`）として、**2020年代の HD-2D グラフィック・ライティング・ミリタリーメカ造形へ全面リメイクする**。

### 4つの基本原則

1. **ゼロ依存・ビルド不要の維持**: バニラ ES Modules + HTML5 Canvas 2D のみで 60fps を維持する。重たい `ctx.shadowBlur` の多用は避け、事前焼き込みスプライトキャッシュやオフスクリーン canvas を活用する。
2. **現行版との完全分離**: ワークツリー・ブランチ・ブラウザ保存領域（`localStorage`）・オンラインランキング（GAS / スプレッドシート）をすべて分離し、相互干渉を防ぐ。
3. **ゲーム性と決定性の保護**: 物理・当たり判定・AI・敵配置・週次マップ決定性（`game.rng` の消費順）は原則変更しない。視覚表現の乱数は決定論的ハッシュまたは専用 RNG で生成する。（例外としてユーザー要望により導入した 4 面の草の通過・破壊仕様は 6 章に明記する。）
4. **戦闘視認性の最優先**: 背景やエフェクトを豪華にしても、地形・自機・敵機・弾・グレネード・クロスヘアの視認性を決して悪化させない（背景装飾輝度 ≤ 前景の 0.45 倍、敵味方の弾色分け、控えめなブルーム）。

---

## 2. ユーザー決定事項の経緯

| 項目 | 決定内容 |
|---|---|
| タイトル・ブランディング | `HOVER ATTACK 2026` として刷新。現行版とは別フォルダ・別ブランチ・別データで管理 |
| ロボット造形 | 自機および敵アタッカーをアニメ「装甲騎兵ボトムズ」の AT（アーマードトルーパー）を彷彿とさせるミリタリー無骨造形へ刷新 |
| 敵メカ・兵器・要塞ギミック | 母艦・戦車・ドローン・スパイダー・敵基地・タレット・バリア・電流床・格納塔・フラッグ・地雷・ピックアップを 2026 年版へ強化 |
| エフェクト・地形・水 | ミサイル煙・爆発・火花・曳光弾・反射ビーム・水・雪・地形ブロックを HD-2D 化 |
| 背景オブジェクト（町・木・工場等） | 3面の町・4面の植物・5面の雪の木とつらら・6面の工場・7面の要塞基地を質感アップグレード＆動的灯り追加 |
| 自機バーナーと弾・グレネードの視認性 | 自機バーナー光彩を背部ノズル基準（敵アタッカー調）へ修正。自機弾＝**オレンジ**（敵弾と同サイズ）、敵弾＝**イエロー**、自機グレネード＝**落ち着いたミリタリーグリーン**、敵グレネード＝**レッド**、光彩は控えめに統一 |
| クロスヘアと HUD 武器選択 | クロスヘアは全背景に対する視認性最優先で**クリアイエロー**、HUD 武器選択表示は自機弾と連動した**オレンジ系統** |
| 洞窟背景 | 全 7 ステージそれぞれの雰囲気に合った固有デザインへ刷新しつつ、低輝度・控えめコントラストで視認性を維持 |
| 4面の草の挙動 | 4 面の草（苔・低いシダ・壁の草・天井の蔓）は弾・ミサイル・グレネードが**通過しつつ削れる**。ただし木（ヤシの木状の高いシダ `tallFern`）は従来通り弾・ミサイルが止まりグレネードが跳ね返る |
| 4面の水グラデーション | 沈んだ陸地（岩）や水位変動でまだらにならないよう、水キャッシュは均一色＋水面基準の毎フレーム透光グラデーション方式へ統一 |

---

## 3. リポジトリ・データ分離仕様

### 3.1 ワークツリーとブランチ

| プロジェクト | ディレクトリ | Git ブランチ | 役割 |
|---|---|---|---|
| 現行版（80年代） | `proj_HoverAttack` | `main` | 無傷で温存 |
| 2026年版（HD-2D） | `proj_HoverAttack2026` | `hoverattack-2026` | 本仕様書の対象 |

### 3.2 `localStorage` キー分離

現行版と同一オリジン（`localhost` 等）で開いてもセーブ・設定・ランキングが競合しないよう、全 5 キーを専用プレフィックスへ分離している。

| 用途 | 現行版キー | HoverAttack2026 キー | 定義ファイル |
|---|---|---|---|
| 週間ランキング | `hoverattack_weekly_ranking` | `hoverattack2026_weekly_ranking` | `src/js/systems/HighScoreManager.js` |
| ステージ別ランキング | `hoverattack_stage_rankings` | `hoverattack2026_stage_rankings` | `src/js/systems/StageRankingManager.js` |
| 進行セーブデータ | `hoverattack_progress` | `hoverattack2026_progress` | `src/js/utils/saveData.js` |
| BGM 音量 | `hoverAttack.bgmVolume` | `hoverattack2026.bgmVolume` | `src/js/constants/audio.js` |
| 環境設定 | `hoverattack.settings` | `hoverattack2026.settings` | `src/js/constants/audio.js` |

### 3.3 オンラインランキング分離

- 専用スプレッドシート: `leaderboard_public/Leaderboard2026.gsheet`（`doc_id: 1Dkis8fvmpBYQBNybVajdw8M3m101z_HaDlItT5cN-zs`）
- `src/js/constants/ui.js` の `LEADERBOARD_URL` は現行 GAS への誤送信を防ぐため初期値 `''`（ローカルランキングのみで安全にオフライン動作）。デプロイ手順は `docs/superpowers/specs/2026-11-26-hoverattack2026-gas-setup.md` を参照。

---

## 4. レンダリングパイプラインと新規モジュール

### 4.1 描画レイヤー順（`src/js/main.js`）

```
1. CaveBackdrop.draw()                … 遠景（視差 0.25x、全7面固有テーマ、オフスクリーン焼き込み）
2. LightingPass.drawAtmosphere()      … 中景パララックス（視差 0.42x）・大気フォグ帯・ゴッドレイ・浮遊ダスト
3. StageEnvironment.drawBehindTerrain … 水の背後キャッシュ（面取り岩の隙間埋め）
4. Map.draw()                         … 地形ブロック（面取り・立体ベベル・金属パネル・積雪）
5. エンティティ＆粒子群               … 要塞ギミック・敵・自機・母艦・弾・ミサイル・爆発・火花・煙
6. Town.draw()                        … 前景の壊せる町・植物・雪の木・つらら・工場・要塞基地＋動的灯り
7. Map.drawTerrainOver()              … 建物土台を岩の縁に馴染ませる地形重ね描き
8. StageEnvironment.drawOverWorld()   … 水前景キャッシュ・水面波＆透光グラデ・コースティクス・滝・泡・雪/霧
9. LightingPass.drawBloom()           … 事前焼き込みラジアルライトによる加算合成（lighter）ブルーム
10. PostFX.draw()                     … 画面空間ビネット・カラグレーディング・被弾フラッシュ・警告パルス
11. HUD.draw() / Crosshair.draw()     … タクティカル HUD・ミニマップ・照準クロスヘア
```

### 4.2 新規追加モジュール

| ファイル | 役割 |
|---|---|
| `src/js/world/LightingPass.js` | 中景パララックス・ゴッドレイ・2層ダスト（`drawAtmosphere`）および、96×96 ラジアルライトスプライトキャッシュを用いた高速加算ブルーム（`drawBloom`） |
| `src/js/ui/PostFX.js` | ビネット（オフスクリーンキャッシュ）、ステージ別カラーグレーディング、HP 減少検知による被弾クリムゾンエッジフラッシュ、低 HP／オーバードライブ／緊急防衛パルス |
| `src/js/world/town/enhance2026.js` | `Town` の建物・植物・雪の木・つらら・工場・要塞基地に対する `source-atop` 質感焼き込みと、破壊連動の動的窓灯り・ランタン・信号灯描画 |
| `tests/hoverattack2026-visuals.test.js` | 2026 年版の分離・造形・エフェクト・色分け・全 7 面背景・ブルーム・PostFX を検証する回帰テスト群 |

---

## 5. 領域別アップグレード仕様

### 5.1 メカ・キャラクター造形（ボトムズ AT 風ミリタリー）

既存の当たり判定寸法・脚関節・破片生成（`debris/`）との整合を保ちながら、無骨な鋳造装甲・リベット・スコープレンズ・グライディングホイール表現へ刷新した。

- **自機ロボット HA-26**（`src/js/entities/player/draw.js`）
  - 丸型ドーム頭部＋回転式 3 連ターレットレンズ（メイン照準＋広角＋精密、照準角度に連動してレンズ位置がシフト）
  - 球形ショルダーアーマー、角型胸部コックピットハッチ＆リベット、背部ミッションパック＆ノズル
  - 脚部のロールバー・降着機構風シリンダー、かかと側グライディングホイール
  - ホバーバーナー光彩（`LightingPass.js`）は足元ではなく背部ノズル座標（`_hoverNozzle()` 基準）に敵アタッカーと同調の控えめな発光として配置
- **敵アタッカー 4 種**（`src/js/entities/attacker/draw.js`, `legs.js`, `afterimage.js`）
  - `heavy`: 重装甲ハッチ胴体・角型重ミッションパック（スタンディングトータス／ファッティー風）
  - `standard`: ドーム頭＋ターレットレンズ・球形肩の標準型 AT（スコープドッグ風）
  - `artillery`: 複眼バイザー＋肩部多連装ロケットポッド・砲撃用ワイド脚（ブルーティッシュ／砲撃型 AT 風）
  - `rival`: 深紅カスタム装甲・ブレードアンテナ・高出力バーナー＆ローラーダッシュ残像（レッドショルダーカスタム風）
- **その他ユニット・設備**
  - 母艦（`Carrier.js`）: 多層重装甲艦体・艦橋ガラス・ドッキングベイ誘導灯・推進ノズル光
  - 戦車（`EnemyTank.js`）: 傾斜装甲砲塔・転輪履帯・排熱グリル
  - ドローン（`EnemyDrone.js`）: 光学センサーアイ・ローターブレード・スラスター
  - スパイダー（`spider/draw.js`）: 多関節機械脚・複眼レンズ・腹部装甲
  - 敵基地（`base/draw.js`）: 要塞コア光彩・冷却フィン・ダメージに応じた破損演出
  - タレット（`turret/draw.js`）: 重厚マウントベース・旋回ターレットハウジング・リコイル砲身・センサーアイ

### 5.2 武装・弾丸・視認性カラー仕様

戦闘中に敵味方の弾種を一瞬で判別でき、かつ背景・爆発に埋もれない配色・サイズ・光彩強度に統一した。

| 対象 | 主色・配色 | サイズ・光彩方針 | 対象ファイル |
|---|---|---|---|
| **自機マシンガン弾** | **オレンジ系**（芯 `#FFF4D6` → 橙 `#FF8C24` / 尾 `rgba(255, 118, 24, ...)`） | 当たり判定（半径 `1.5`）は変えず、描画サイズ `drawRadius = ENEMY_BULLET_RADIUS(2)` として敵弾と同等に統一。ブルームは控えめ（半径 7〜8px・低アルファ） | `PlayerBullet.js`, `Bullet.js`, `LightingPass.js` |
| **敵通常弾 / バースト弾** | **イエロー系**（芯 `#FFFCE6` → 黄 `#FFD838`） | 半径 `2`、控えめな曳光尾とブルーム | `Bullet.js`, `EnemyBullet.js`, `LightingPass.js` |
| **自機グレネード** | **落ち着いたミリタリーグリーン**（弾体 `#4A7A4C` / 帯 `#8AB87E` / 信管 LED `#6ED678`） | ブルーム `'85, 175, 105'` で控えめ（半径 9px） | `Grenade.js`, `LightingPass.js` |
| **敵グレネード** | **レッド系**（現行踏襲の赤弾体・赤信管 LED） | ブルーム赤系で控えめ | `Grenade.js`, `LightingPass.js` |
| **ミサイル / 誘導弾 / 巡航ミサイル** | 金属弾体・弾頭ライン・多層推進炎・膨張する立体煙プルーム | `Missile.js`, `EnemyHomingMissile.js`, `EnemyCruiseMissile.js`, `particles/weaponFx.js` |
| **反射ビーム / 基地レーザー** | 芯線＋外周プラズマシース・反射点スパーク | `ReflectBeam.js`, `BaseLaser.js` |
| **クロスヘア** | **クリアイエロー**（`rgba(255, 255, 0, 0.9)`、ロックオン `#FFFF00`） | 全 7 ステージ背景に対する最高視認性を優先 | `constants/core.js`, `Crosshair.js` |
| **HUD 武器選択** | **オレンジ系統**（`#FF922E` / `#FFB454` 系ハイライト） | 自機弾の色と統一し、選択中武装を直感的に視認 | `ui/hud/weapons.js`, `ui/HUD.js` |

### 5.3 要塞ギミック・アイテム・パーティクル

- **要塞ギミック**: 電磁バリア（`FortressBarrier.js`：六角ハニカム走査線＆放出器放電）、電流床（`ElectricFloor.js`：電極アーク放電）、格納塔（`StorageTower.js`：隔壁シャッター＆警告灯）、フラッグ（`Flag.js`：布の揺らぎ＆金属ポール光沢）、地雷（`Landmine.js`：鋳造ケース＆警告LEDパルス）。
- **アイテム**: `PickupItem.js`, `ExtraLifeKit.js` にホログラム枠・アイコン立体化・控えめな収集光彩を追加。
- **エフェクト**: 爆発（`particles/explosion.js`：衝撃波リング＋熱核＋黒煙）、火花・煙（`particles/weaponFx.js`：速度伸びストリーク・ソフト煙）、水しぶき・雪・瓦礫（`particles/terrainFx.js`, `DestructionFinale.js`）。

### 5.4 全 7 ステージ固有の洞窟遠景＆中景大気

`STAGE_ENVIRONMENTS` の既存 `backdrop` 契約（`['cave','cave','cave','wet','snow','fog','machine']`）を壊さず、`CaveBackdrop.js` の `resolveStageTheme(paletteFill, backdrop)` によって 1〜3 面の `'cave'` もパレット色から自動判別し、全 7 面固有のテーマを描き分ける。

| ステージ | テーマ ID | 遠景（`CaveBackdrop.js`, 0.25x） | 中景・大気（`LightingPass.js`, 0.42x） |
|---|---|---|---|
| **Stage 1** | `cave_mine` (`#8B4513`) | 赤土の鍾乳洞大アーチ、鍾乳石＋石筍、古い坑道木組支保工シルエット、琥珀鉱脈 | 暖色ゴッドレイ・赤土洞窟岩柱・微細ダスト |
| **Stage 2** | `cave_orb` (`#A0522D`) | 斜面断層石柱・斜め地層ライン、黒曜石＆紫リム結晶クラスター、下層地熱霞＆地熱亀裂 | 斜め断層岩柱シルエット・紫〜赤銅色大気光 |
| **Stage 3** | `cave_town` (`#B8860B`) | 黄金砂岩の地下渓谷、遠景のシバーム風日干し煉瓦の塔群・極低輝度アンバー窓、吊り橋シルエット | 段丘メサ砂岩柱・黄金砂塵ダスト |
| **Stage 4** | `wet` (`#2E8B57`) | 翡翠の地底湖、遠景の細長い滝カーテン、深水帯＆水面シマー、滴り、古代シダシルエット、控えめな発光苔 | 翠青ゴッドレイ・湿潤ミスト帯 |
| **Stage 5** | `snow` (`#4682B4`) | 氷河クリスタル大氷洞、2 層オーロラ天窓カーテン、透光氷柱、遠景の雪の針葉樹林シルエット、冷気霧帯、氷晶スパークル | 氷柱シルエット・冷光ゴッドレイ・氷晶ダスト |
| **Stage 6** | `fog` (`#4B3621`) | 霧の巨大地下工業地帯、水平連絡ダクト橋、ドームサイロ、ノコギリ屋根工場棟＋高煙突＆蒸気プルーム、ガントリークレーン・鉄塔 | 工業トラス柱・スモッグ霧帯・暖色排気塵 |
| **Stage 7** | `machine` (`#483D8B`) | 機械要塞中枢、六角ハニカム装甲隔壁、放射放熱リブ付き巨大サーキュラーリアクター、立体配管・隔壁パネル・控えめ LED | 要塞隔壁柱・青白サーマル光筋 |

**視認性保証ルール**:
- 不透明装飾色の輝度はすべて各ステージ前景パレット輝度の **0.45 倍以下**（`tests/environment-backdrop.test.js` で自動検証）。
- 遠景生成末尾に `voidColor` の極薄い大気遠近ベールを重ねてコントラストを鎮静化（`ctx.globalAlpha` は一切不使用）。
- ゴッドレイ不透明度は `0.048`〜`0.060`、浮遊ダストサイズは `0.85`〜`2.1px`（不透明度 `0.08`〜`0.22`）に抑制し、弾丸と誤認しない設計。

### 5.5 地形ブロック・水・町＆植物＆工場＆要塞基地

- **地形ブロック**（`src/js/world/mapRender.js`, `panelBlocks.js`）
  - 岩タイルの立体ベベル・ひび割れ陰影・地層トーン強化。要塞・工場メタルパネルの面取り・リベット・接合溝を強化（既存 `terrain-shape-drawing-invariance.test.js` の輪郭・形状契約を維持）。
- **4 面の水**（`src/js/world/environment/water.js`）
  - オフスクリーンキャッシュ（前景 `cache`・面取り岩背後 `behindCache`）は透明感の高い淡い深層色（`WATER_DEEP_FILL = 'rgba(18, 96, 166, 0.20)'`）で完全統一し、沈んだ陸地や水位変動によるまだら・縦縞・岩角の浮きを構造的に防止。
  - `drawOverWorld` にて毎フレーム現在の水面（`segments`）から下方向 80px（8px 刻み × 10 段）へ、**液面近くほど澄んだアクアブルーで、液面から遠ざかるに従って青みが薄くなり透明（`WATER_DEEP_FILL`）へ溶け込んでいくグラデーション**（`WATER_SURFACE_BANDS`）と 2 層コースティクスを重ねる。沈んだ陸地（岩）を挟んでも同じ水深は水平一直線に揃い、乾いた空気の空洞を挟んだ下の別池だけ遮断する。
  - 滝の両縁シマー・中央白泡ストリーク・多層着水しぶき・透光ガラス気泡（芯 `fillRect` 契約維持）を追加。
- **町・植物・雪の木・つらら・工場・要塞基地**（`src/js/world/town/enhance2026.js`, `Town.js`, `fireFx.js`, `townDamage.js`）
  - `paintParts()` 直後に `globalCompositeOperation = 'source-atop'` で輪郭の内側のみへ立体シェーディング・煉瓦目地・葉脈・雪晶・透光氷柱・金属リベットを焼き込む（`fillRect` 不使用で既存描画契約を完全維持）。
  - 窓灯り・ランタン・信号灯の位置を `extractBuildingLights()` で抽出し、該当かけらが残っている間だけ微細に揺らぐ動的灯り（`drawBuildingLights()`）と加算ブルームを描画（建物が破壊されると該当灯りも自動消灯）。

### 5.6 UI・タイトル・HUD・ポストエフェクト

- **フォント＆テーマ**（`index.html`, `src/style.css`, `src/js/ui/theme.js`）: `Orbitron`（見出し）/ `Rajdhani`（UI ラベル）/ `JetBrains Mono`（数値・HUD）を採用。
- **タイトル画面**（`src/js/ui/screens/titleScreen.js`）: `HOVER ATTACK` メインロゴ＋ `2026` バッジ、奥行きのあるタクティカル背景演出。
- **HUD**（`src/js/ui/HUD.js`, `hud/layout.js`, `hud/units.js`, `hud/weapons.js`, `hud/alerts.js`）: 半透明ダークネイビーパネル（`rgba(6, 11, 22, 0.86)`）、オレンジ系武器選択ハイライト、視認性の高いユニットゲージ・警告バナー。
- **ポストエフェクト**（`src/js/ui/PostFX.js`）: シネマティックビネット、ステージ別微細カラーグレーディング、被弾クリムゾンエッジフラッシュ、低 HP／オーバードライブ／緊急防衛のエッジパルス。

---

## 6. ゲームプレイ仕様の差分（4面の草の通過・破壊）

現行版 HoverAttack とゲーム挙動が異なる唯一の意図的変更点（ユーザー要望による仕様）。

### 6.1 4 面の植物の分類と当たり判定

| 4 面の植物 `kind` | 分類 | かけら属性 | 弾・ミサイル・グレネードの挙動 |
|---|---|---|---|
| `tallFern`（高いシダ＝ヤシの木状） | **木**（従来通り） | `MAT_PLANT \| SOLID` | 弾・ミサイルは当たって止まる（ミサイルは爆発）、グレネードは跳ね返る |
| `moss`（床の苔） / `lowFern`（低いシダ） / `wallMoss`（壁の苔） / `wallFern`（壁のシダ） / `vine`（天井の蔓） | **草**（2026 新仕様） | `MAT_PLANT`（非 `SOLID`） | **弾（自機・敵）・ミサイル・グレネードが止まらず・跳ね返らずに通過し、通り道に沿って草が削れ葉が舞う**（支えを失った先端も千切れて落ちる） |

- 5 面の雪の木（`snowTrees.js`）は `finish(art, kind, solid = true)` の既定値により従来通り `SOLID`。
- 3・6・7 面の建物・手すり・足場の挙動は従来通り一切変更なし。
- グレネード軌道プレビュー（`CombatActions.js` の `_calcGrenadeTrajectory`）の仮想弾には `preview: true` を付与し、照準中に草を削らないようにしつつ、草を素通りして木（`tallFern`）と岩だけで正確に跳ね返る予測線を描く。
- 草は弾を止めず自爆しないため、発射位置に重なっている草も `st.ignore` 対象外とし、草むらの中から撃ったときも目の前の草が自然に削れる。
- 乱数消費順は一切変わらないため、週次マップの植物配置・敵配置は現行版と同一。

---

## 7. テスト契約と検証体制

すべての既存テスト契約を維持しつつ、2026 年版固有の回帰テストを追加している（最終検証時点: **3,610 pass / 0 fail / 1 skipped**）。

### 7.1 維持している主要契約

- `tests/cave-backdrop.test.js` / `tests/environment-backdrop.test.js`: 遠景での `globalAlpha` 不使用、帯数・3階調順序、装飾輝度 ≤ 0.45×前景、`game.rng` 非汚染、完全決定論。
- `tests/environment-water-draw.test.js`: `drawOverWorld` での `drawImage` 1 回・`stroke` 1 回・グラデーション API 0 回、差分再描画と全列再描画の上端 Y・塗り回数・**塗り色**の完全一致、沈んだ陸地直下の均一色保証。
- `tests/plants-build.test.js` / `tests/plants-town.test.js`: `tallFern` の `SOLID` 維持、草 5 種の非 `SOLID`・弾/ミサイル/グレネード通過＆削れ・`preview: true` 無傷保証。
- `tests/terrain-shape-drawing-invariance.test.js` / `tests/town-draw.test.js`: 地形・建物の形状および `fillRect` 契約維持、Node テスト用 `fake-ctx` / `PixelCanvas` での安全動作。
- `tests/hoverattack2026-visuals.test.js`: ストレージ＆ランキング分離、タイトルロゴ、LightingPass、PostFX、ボトムズ AT 自機＆敵ロボ造形、弾色分け＆バーナー位置、全 7 面洞窟背景描き分け。

---

## 8. 調整用定数・ファイル対応表

| 調整したい項目 | ファイル | 主な定数・箇所 |
|---|---|---|
| 遠景の明るさ・コントラスト | `src/js/world/CaveBackdrop.js` | `VOID_DARKEN` / `ROCK_DARK_DARKEN` / `ROCK_LIGHT_DARKEN` |
| 全 7 面遠景のアクセント色 | `src/js/world/CaveBackdrop.js` | `AMBIENT_ACCENTS` |
| ゴッドレイ・ダスト・中景シルエット | `src/js/world/LightingPass.js` | `ATMOSPHERE_PRESETS`（`rayAlpha`, `count`, `pillar`, `rim`） |
| 機体・弾・爆発ブルーム強度 | `src/js/world/LightingPass.js` | `drawBloom()` 内の `stampLight(...)` 半径・アルファ |
| クロスヘア色 | `src/js/constants/core.js` / `src/js/ui/Crosshair.js` | `COLOR_CROSSHAIR` / ロックオン色 |
| 自機弾・敵弾の配色と描画サイズ | `src/js/entities/PlayerBullet.js` / `Bullet.js` | `drawRadius`, オレンジ／イエロー配色 |
| グレネード配色（自機緑・敵赤） | `src/js/entities/Grenade.js` | `draw()` 内の自機側グリーン定数群 |
| HUD フォント・背景・武器選択色 | `src/js/constants/ui.js` / `src/js/ui/hud/weapons.js` | `HUD_FONT`, `HUD_BG_COLOR`, オレンジハイライト色 |
| 4 面の草の通過削り幅・間隔 | `src/js/constants/stageProps.js` | `PLANT_PASS_CHIP_RADIUS`, `PLANT_PASS_CHIP_STEP` |
| 4 面の水のベース色・液面グラデーション | `src/js/world/environment/water.js` / `src/js/constants/water.js` | `WATER_DEEP_FILL`, `WATER_SURFACE_BANDS`, `WATER_FILL`（滝用） |
| ポストエフェクト（ビネット・被弾フラッシュ） | `src/js/ui/PostFX.js` | `GRADE_BY_BACKDROP`, `_ensureVignette()` |
| オンラインランキング URL | `src/js/constants/ui.js` | `LEADERBOARD_URL` |

---

## 9. 実装コミット履歴（`09ac0ef..HEAD`）

| コミット | 概要 |
|---|---|
| `846ca4d` | HoverAttack2026 へ 2020 年代 HD-2D グラフィック・演出刷新とランキング・ストレージ分離（`LightingPass`, `PostFX`, タイトル/HUD/テーマ刷新） |
| `c06a00a` | ロボット造形と多層 HD-2D 背景を 2026 年版へ刷新（全敵ロボ・母艦・基地・背景） |
| `aba0e04` | 自機・敵アタッカー 4 種をボトムズ AT（アーマードトルーパー）風造形へ刷新 |
| `126c1e3` | ミサイル煙・爆発・火花・地雷・水・遠景・ブロック描画を 2026 年版 HD-2D へ強化 |
| `6586be8` | タレット・要塞ギミック・フラッグ・曳光弾・反射ビーム・ピックアップの描画をアップグレード |
| `b15ecef` | 背景の木々・植物・つらら・町・工場・要塞基地の描画をアップグレード（`enhance2026.js` 新設・動的灯り） |
| `1a743f5` | 自機バーナー光彩位置を背部ノズル基準へ修正、自機弾（橙）・敵弾（黄）・自機グレネード（緑）・敵グレネード（赤）の配色＆控えめ光彩統一 |
| `b3a1c41` | 自機弾の描画サイズを敵弾と同等に統一しオレンジ視認性を調整 |
| `eb908bb` | クロスヘアと HUD 武器選択をオレンジ系統へ統一 |
| `44f6b91` | クロスヘアを視認性の高いクリアイエローへ戻す |
| `4a8370a` | 自機グレネードを落ち着いたミリタリーグリーンへ調整 |
| `16efb50` | 全 7 ステージ別の洞窟背景と中景大気を視認性重視でアップグレード |
| `f0b287f` | 4 面の草を弾・ミサイル・グレネードが通過しつつ削れるよう変更（高いシダは従来通り） |
| `15741bd` | 4 面の水グラデーションが沈んだ陸地や水位変動でまだらになる不具合を修正 |

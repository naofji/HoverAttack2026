# HoverAttack2026 オンラインランキング セットアップ手順（Leaderboard2026.gsheet）

`HoverAttack2026` は現行の `Leaderboard.gsheet` とは分離された専用スプレッドシート
**`leaderboard_public/Leaderboard2026.gsheet`**（`doc_id: 1Dkis8fvmpBYQBNybVajdw8M3m101z_HaDlItT5cN-zs`）に記録します。

## 1. スプレッドシートのシートとヘッダを用意する

Google Drive 上で `Leaderboard2026.gsheet` を開き、以下の **3つのシート** を正確な名前で用意して 1 行目にヘッダを入れます。

1. **`Scores`**（A1..H1）:
   `timestamp` | `weekId` | `name` | `score` | `mission` | `clearTime` | `country` | `tries`
2. **`Fame`**（A1..H1）:
   `weekId` | `rank` | `name` | `score` | `mission` | `clearTime` | `country` | `tries`
3. **`StageScores`**（A1..G1）:
   `timestamp` | `weekId` | `name` | `stage` | `timeMs` | `score` | `country`

## 2. Apps Script（`gas/Code.gs`）を配置してデプロイ

1. `Leaderboard2026.gsheet` のメニュー「拡張機能」→「Apps Script」を開く。
2. 既定の `コード.gs`（または `Code.gs`）の中身を、このリポジトリの `gas/Code.gs` の内容で置き換えて保存する。
3. 関数 `doGet` を一度手動「実行」して、`@OnlyCurrentDoc` の権限承認を通す（読むだけで何も書き換えない）。
4. 右上「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」を選択。
   - **次のユーザーとして実行**: 自分
   - **アクセスできるユーザー**: 全員
5. 発行された **ウェブアプリの URL（末尾が `/exec`）** をコピーする。

## 3. 週次トリガー設定（殿堂スナップショット）

1. Apps Script 左メニュー「トリガー」→「トリガーを追加」。
2. 実行する関数 = `weeklySnapshot`、イベントのソース = 時間主導型、タイプ = 週ベースのタイマー、曜日 = 月曜（UTC 月曜 0 時以降になる時刻）。

## 4. ゲーム側へ URL を設定

1. `src/js/constants/ui.js` の `LEADERBOARD_URL` に手順 2 でコピーした `/exec` URL を貼る。
2. `curl -sL '<URL>' | head -c 500` で `{"ok":true,"weekId":...,"stageRankings":[...]}` が返ることを確認する。

※ URL 未設定（`''`）の間は、ローカルランキング（`hoverattack2026_*` キー）のみで安全にオフライン動作します。

## 5. `clasp` でコードを更新するとき（2026-11-29 接続確認済み）

手でエディタに貼り直さず、`clasp` で更新する。現行 HoverAttack 側のプロジェクト ID と取り違えないよう、必ず以下の **HoverAttack2026 専用 ID** を使うこと。

- **プロジェクトID（スクリプトID）**: `1vrOVc-oBTpLrSnQJ_2XHyLahSaNRVnWTgwDyjMGGJwNrDqYparkX-PJk`
- **本番のデプロイID**: `AKfycbxHfm_whF0lphPNUY6k1uqtoJ4wBhzPDlJBGWnxZ3WLmD6WRuawQbpboaqCJx9uXrGX`
  （`src/js/constants/ui.js` の `LEADERBOARD_URL` に入っている `/s/<これ>/exec`）

```bash
# 作業用ディレクトリを作り、.clasp.json を置く（リポジトリ直下では作業しない）
mkdir -p /tmp/gaspush2026 && cd /tmp/gaspush2026
echo '{"scriptId":"1vrOVc-oBTpLrSnQJ_2XHyLahSaNRVnWTgwDyjMGGJwNrDqYparkX-PJk","rootDir":"."}' > .clasp.json

clasp pull                              # 今デプロイされている中身を取得
diff -u コード.js <リポジトリ>/gas/Code.gs  # ★ 差分を必ず見る

cp <リポジトリ>/gas/Code.gs コード.js    # ★ ファイル名は「コード.js」にする（Code.gs のままだと二重定義になる）
clasp push --force

# 既存のデプロイを新バージョンに差し替える（URL は変わらない。-i を忘れないこと）
clasp create-deployment -i AKfycbxHfm_whF0lphPNUY6k1uqtoJ4wBhzPDlJBGWnxZ3WLmD6WRuawQbpboaqCJx9uXrGX -d "変更の要約"
```

- スクリプト側のファイル名は既定の日本語名 **`コード.js`**。`Code.gs` のまま push すると別ファイルが増えて関数が二重定義になる。
- `clasp push` だけでは本番の `/exec` に反映されない。必ず `-i <本番のデプロイID>` 付きで `create-deployment` を実行する。
- 更新後は `curl -sL '<URL>' | head -c 500` で `{"ok":true,...}` が返ることを確認する。

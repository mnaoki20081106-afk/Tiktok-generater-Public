# X-Bunseki サブモジュールの記録

このリポジトリには、以前 X 監視エンジン **X-Bunseki** がサブモジュールとして入っていました。
2026-12-14 にサブモジュールを外しました。このフォルダはその記録です。
X-Bunseki のリポジトリ自体は削除しておらず、そのまま使われています。

## サブモジュールの設定（外す直前）

| 項目 | 値 |
|---|---|
| パス | `X-Bunseki` |
| URL | https://github.com/mnaoki20081106-afk/X-Bunseki.git |
| 追跡ブランチ | `main` |
| 最後に固定していたコミット | `1a31831c8f32fe4915ffff5c19d2393aba44102a` |
| 追加したコミット | `b10f418`（2026-09-22「Integrate X-Bunseki monitoring engine as submodule」） |
| 最後の参照更新 | `ddc2004`（2026-12-13「chore(x-engine): sync X-Bunseki 1a31831…」） |
| 参照の更新回数 | 38回（追加から外すまで） |

`.gitmodules` の中身はそのまま [`gitmodules.txt`](./gitmodules.txt) に残しています。

## 何に使っていたか

- サイト（post-link.net）のコードは、X-Bunseki のファイルを直接読んでいませんでした。
  `tsconfig.json` と ESLint でも除外されています。
- 管理画面からのキーワード変更は、GitHub API 経由で X-Bunseki/main の
  `keywords.txt` / `keywords_combo.txt` / `keywords_ng.txt` へ書き込んでいます
  （`lib/x-monitor.ts` など）。これはサブモジュールが無くても動きます。
- X-Bunseki の GitHub Actions からの通知は、OIDC で
  `mnaoki20081106-afk/X-Bunseki` のワークフローかどうかを確認しています（`lib/github-actions-oidc.ts`）。
  これもサブモジュールとは無関係です。
- `sync-x-bunseki.yml` が15分ごとに X-Bunseki の main を確認していました。
  実行時の出力ファイル以外に変更があれば、このリポジトリのサブモジュール参照を更新するコミットを入れていました。

## 外した理由

Vercel はデプロイのたびにサブモジュールも取得します。X-Bunseki は学習データ
（`data/training_snapshots/part-*.jsonl`、1ファイル約32MB）などで中身が約1.4GBあり、
最新版だけを取得しても圧縮後で約135MBあります。

その結果、デプロイのたびに **リポジトリの取得だけで約8分30秒** かかっていました
（2026-12-13 のビルドログ「Cloning completed: 8:30.044」）。
実際のビルドは約9秒、デプロイも約9秒です。
さらに同期ワークフローが参照を更新するたびに、この重いデプロイがもう1回走っていました。

## このフォルダの中身

| ファイル | 元の場所 | 内容 |
|---|---|---|
| `gitmodules.txt` | `.gitmodules` | サブモジュール設定 |
| `sync-x-bunseki.yml` | `.github/workflows/sync-x-bunseki.yml` | 参照の自動更新ワークフロー（ここでは動きません） |
| `x-submodule-change-filter.mjs` | `scripts/` | 「実行時の出力だけの変更」を除外する判定 |
| `check-x-submodule-filter.mjs` | `scripts/` | 上の判定のテスト（`npm test` からは外しています） |

## 元に戻す場合

```bash
git submodule add -b main https://github.com/mnaoki20081106-afk/X-Bunseki.git X-Bunseki
git -C X-Bunseki checkout 1a31831c8f32fe4915ffff5c19d2393aba44102a   # 外した時点に合わせる場合
git mv archive/x-bunseki-submodule/sync-x-bunseki.yml .github/workflows/sync-x-bunseki.yml
git mv archive/x-bunseki-submodule/x-submodule-change-filter.mjs scripts/
git mv archive/x-bunseki-submodule/check-x-submodule-filter.mjs scripts/
# package.json の test に `node scripts/check-x-submodule-filter.mjs` を戻す
# .github/workflows/ci.yml の checkout に `submodules: recursive` を戻す
```

戻すと、Vercel のデプロイは再び毎回8分以上かかるようになります。

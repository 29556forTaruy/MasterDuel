# MDnote：開発上の決まり

## 日本語フォント（必ず守る）

- 中国語圏向けのフォント（PingFang、Microsoft YaHei、SimSun、Noto Sans SC / TC、WenQuanYi など）は、CSS・HTML・画面写真のどこにも使わない
- `<html lang="ja">` を外さない
- フォント指定は `src/styles/base.css` の `--font-ja` だけを使う。`system-ui` や `-apple-system` を日本語フォントより前に置かない
- この開発環境の既定フォントは中国語圏向けなので、画面写真を撮る時は実際に使われたフォントを確認する（`tests/e2e/app.spec.ts` の検査が通ること）
- `tests/unit/fonts.test.ts` と E2E のフォント検査を消したり弱めたりしない

## 文章

- 画面の文言、コメント、文書は日本語で書く

## 規約と権利

- ゲームクライアントの読み取り、自動操作、画面への重ね表示は実装しない。入力は手入力だけ
- カード画像は使わない
- 公開リポジトリなので、個人の戦績データやアーティファクトの識別子をコミットしない

## 保存層

- Claude 版データベースでは、文書の新規作成（set）を `src/store/claudeDb.ts` の外で行わない。変更はマージ更新だけで行う
- 対戦は「更新時刻つきの完全なレコード」として書き、削除は削除印で表す（`src/store/repo.ts`）
- `md-senseki-note`（端末内データベース名、書き出しファイルの `app`、キャッシュ名）は改名前の値のまま変えない。変えると保存済みの戦績や過去の書き出しが読めなくなる
- 保存層を変えたら `tests/unit/repo.test.ts`（偽のデータベースに対する契約テスト）を通す
- アーティファクトの枠内では alert / confirm / prompt、サービスワーカー、`<a download>`、外部への通信が使えない。画面の切り替え名に settings、sidebar、customize、upgrade、downloads は使えない

## 確認の手順

- `npm run check`（型検査・静的検査・単体テスト・ビルド）
- `npm run e2e -- --trace off`

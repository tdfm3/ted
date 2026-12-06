# ted

**ted - Markdown 表エディター**：Markdown の表を、表計算ソフトのような格子で編集して書き戻す VS Code 拡張。

- 表の上の「Edit Table」（または Ctrl+Alt+T）で、エディタの横に格子のビューが開く
- 行・列の追加と削除、列の配置、Excel / Word との貼り付けとコピーができる
- 書き戻すのは元の表の場所だけ。文書の他の部分は変えない
- 書き戻す前にフォーマットチェック（TED001〜006）を行う

使い方は [docs/guide.md](docs/guide.md) を参照。

## 導入

VS Code 1.90 以上、ビルドには Node.js 22 以上が必要。

```
npm install
npm run package:editor
code --install-extension package/editor/dist/ted-editor.vsix
```

## 構成

```text
package/
  core/                 ドメイン（純粋関数と不変の値。何にも依存しない）
    src/table/          表の規則、値オブジェクト、検査
    src/editing/        編集セッション、操作、列バッファ
    src/document/       文書の中の表：表を見つける、探し直す、書き戻しの計画
    src/markdown/       Markdown 記法の読み替えと正準形
    src/clipboard/      クリップボードの HTML の表と TSV
  editor/               VS Code 拡張
    src/application/    ユースケースとポート（VS Code に依存しない）
    src/infrastructure/ VS Code の API を使うアダプタ、コマンド、CodeLens
    src/presentation/
      host/             格子の HTML、メッセージの型、文言
      webview/          Webview で動くスクリプト
    src/extension.ts    組み立て（拡張の入口）
samples/                動作サンプル兼テストの入力
scripts/icon/           拡張のアイコンを描くスクリプト（npm run icon）
docs/guide.md           利用ガイド
```

層の間の依存の向き（外側から内側への一方向）は、2 つの `architecture.test.ts` が import を読んで検査する。

| 設計の要点 | 内容 |
|---|---|
| 開く単位 | 表 1 個につきビュー 1 つ（文書全体のカスタムエディタにはしない） |
| 編集中の正 | 拡張側（host）が持つ表のモデル。Markdown は書き戻すまで変えない |
| 取り消し | host が持つスナップショットの履歴 |
| 書き戻す体裁 | 列幅を揃えない最小形（正準形）。全角文字でずれず、差分が小さい |
| 書き戻し先の特定 | 行番号ではなく、表のテキストと内容で探し直す |

## 開発

| 目的 | コマンド |
|---|---|
| 依存の導入 | `npm install` |
| ビルド | `npm run build` |
| テスト | `npm test` |
| 型検査 | `npm run typecheck` |
| vsix の生成 | `npm run package:editor` |
| アイコンの生成 | `npm run icon` |

設計の文書（要求、設計、改修の規約、作業の記録）は公開していない。ソースとテストのコメントには、それらの文書（`AGENTS.md`、`docs/` の設計の文書、`.steering/`）を指すものがある。

## ライセンス

[MIT](LICENSE)

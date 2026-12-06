import type { Rejection, RejectionCode, RuleId, TableErrorParams, TableIssue } from '@ted/core';
import type { ApplicationMessageId, Message, MessageId } from '../../application/notification';
import type { UnsavedChoice } from '../../application/ports';

/**
 * 利用者に見せる文言の対応表（表示する側が持つ）。
 * core は拒否の理由を、アプリケーションは手順の結果を、コードと値（params）で伝え、文言を持たない。ここで文に組み立てる。
 * アプリケーションの通知の ID は型だけを参照する（docs/architecture.md の依存のルール）。
 * 拡張の名前の接頭辞（`ted: `）は持たない。付けるのは表示するアダプタ。
 * vscode に依存させないのは、テストから直接呼んで文言を固定するため。
 */

/** params の値を文字列にする（無ければ ?。core が値を入れ忘れても、文は組み立てられるようにする） */
function param(params: TableErrorParams, key: string): string {
  const value = params[key];
  return value === undefined ? '?' : String(value);
}

const REJECTION_TEXT: Readonly<Record<RejectionCode, (params: TableErrorParams) => string>> = {
  headerRowNotDeletable: () => '見出し行（1 行目）は削除できません',
  lastColumnNotDeletable: () => '最後の列は削除できません',
  rowCountMismatch: (p) =>
    `行数が違う表からの貼り付けはできません（コピー元 ${param(p, 'sourceRows')} 行 / この表 ${param(p, 'tableRows')} 行）`,
  pasteTooLarge: (p) => `大きすぎて貼り付けられません（${param(p, 'maxRows')} 行 × ${param(p, 'maxColumns')} 列まで）`,
  noSuchColumn: () => 'その列はありません',
  noSuchRow: () => 'その行はありません',
  invalidTable: () => '表の形が正しくありません',
  columnSelectionActive: () => '列の範囲指定中は貼り付けできません（ESC で解除）',
  columnBufferEmpty: () => '先に Ctrl+Shift+C で列をコピーしてから実行します',
};

/** 拒否（表の規則と、編集セッションの規則）を、状態バーに出す文にする */
export function rejectionText(rejection: Pick<Rejection, 'reason' | 'params'>): string {
  return REJECTION_TEXT[rejection.reason](rejection.params);
}

/** 貼り付けの通知で、HTML の表から読んだときだけ添える言葉 */
function via(params: TableErrorParams): string {
  return params['source'] === 'html' ? 'HTML 形式・' : '';
}

const APPLICATION_TEXT: Readonly<Record<ApplicationMessageId, (params: TableErrorParams) => string>> = {
  columnsCopied: (p) => `列を ${param(p, 'count')} 列コピーしました`,
  columnsPasted: (p) => `列を ${param(p, 'count')} 列貼り付けました`,
  columnsCut: (p) => `列を ${param(p, 'count')} 列切り取りました（Ctrl+Shift+V で貼り付け・Ctrl+Z で戻せます）`,
  columnsCleared: (p) => `列を ${param(p, 'count')} 列空にしました（Ctrl+Z で戻せます）`,
  allCellsCleared: () => 'すべてのセルが空です（1 セル以上に値を入れないと書き戻せません）',
  nothingToUndo: () => 'これ以上戻せません',
  nothingToRedo: () => 'やり直せる操作はありません',
  nothingToPaste: () => '貼り付けるものがありません',
  blockPasted: (p) => `${param(p, 'height')} 行 × ${param(p, 'width')} 列を貼り付けました（${via(p)}Ctrl+Z で戻せます）`,
  blockPastedAndGrown: (p) =>
    `${param(p, 'height')} 行 × ${param(p, 'width')} 列を貼り付けました（${via(p)}表は ${param(p, 'rows')} 行 × ${param(p, 'columns')} 列になりました）`,
  notMarkdown: () => 'Markdown ファイルで実行してください',
  documentNotOpen: () => '対象の Markdown ファイルを開いてから実行してください',
  unsupportedTable: () => 'この表はビューで編集できません（コードブロック・引用・リストの中の表は対象外です）',
  cellCopied: () => 'セルの値をコピーしました',
  columnsCopiedToClipboard: (p) => `${param(p, 'count')} 列をコピーしました（Excel へ貼り付けられます）`,
  busyEditing: () => 'セルの編集中は実行できません（Enter で確定してから）',
  hasErrors: (p) => `エラーがあるため書き戻せません（${param(p, 'count')} 件。Ctrl+Shift+M）`,
  documentUnreadable: () => '元の Markdown ファイルを開けません',
  originNotFound: () =>
    '元の表が見つかりません（テキスト側で表が書き換えられたか削除されました）。このビューは閉じて開き直してください（閉じるときは「破棄」）',
  writeBackFailed: () => '書き戻しに失敗しました',
  noChange: () => '変更はありません（Markdown はそのままです）',
  writtenBack: () => '書き戻しました',
  unsavedChanges: () => '表の変更を Markdown へ書き戻していません',
  unexpectedError: (p) => param(p, 'message'),
};

/** 通知の ID が、拒否の理由のコードか */
function isRejectionCode(id: MessageId): id is RejectionCode {
  return Object.prototype.hasOwnProperty.call(REJECTION_TEXT, id);
}

/** 通知（拒否の理由か、手順の結果）を、表示する文にする。件数などは params で渡す */
export function messageText(message: Message): string {
  const params = message.params ?? {};
  return isRejectionCode(message.id)
    ? rejectionText({ reason: message.id, params })
    : APPLICATION_TEXT[message.id](params);
}

/** 閉じるときの確認のボタンの文 */
export const UNSAVED_CHOICE_LABEL: Readonly<Record<UnsavedChoice, string>> = {
  writeBack: '書き戻す',
  discard: '破棄',
  return: 'ビューに戻る',
};

/** CodeLens（Markdown の各表の 1 行目）の題名。その表をビューで開いているときは、そう添える */
export function codeLensTitle(open: boolean): string {
  return open ? '$(edit) Edit Table（開いています）' : '$(edit) Edit Table';
}

/** CodeLens の説明（マウスを重ねたときに出る） */
export const CODE_LENS_TOOLTIP = 'この表を ted の格子ビューで開く（列 A, B, C… / 行 1, 2, 3… の格子で編集）';

const ISSUE_TEXT: Readonly<Record<RuleId, (params: TableErrorParams) => string>> = {
  TED001: () => '表が空です（1 セル以上に値を入れてください）',
  TED002: () => '見出し行（1 行目）が全て空です',
  TED003: (p) => (p['row'] !== undefined ? `${param(p, 'row')} 行目が全て空です` : `列 ${param(p, 'column')} が全て空です`),
  TED004: (p) => `見出し「${param(p, 'name')}」が重複しています（セル ${param(p, 'cells')}）`,
  TED005: (p) => `セル ${param(p, 'cell')} に制御文字が含まれます（Markdown の行構造を壊します）`,
  TED006: (p) => `セル ${param(p, 'cell')} の <br> は改行として保存されます`,
};

/** 検査の指摘を、問題パネルとセルの title に出す文にする（規則の ID は含めない） */
export function issueText(issue: TableIssue): string {
  return ISSUE_TEXT[issue.rule](issue.params);
}

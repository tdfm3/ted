import {
  cellRangeAt,
  EditSession,
  errorsOf,
  findTableAtLine,
  formatTable,
  fromHtmlTable,
  fromTsv,
  inspect,
  looksLikeUnsupportedTable,
  newOrigin,
  originAfterWriteBack,
  originAt,
  planWriteBack,
  relocate,
  shiftTracked,
  Table,
  tableNumber,
  toSingleCellText,
  toTsv,
  type CellPosition,
  type ColumnBuffer,
  type CommandResult,
  type LineChange,
  type Origin,
  type PasteResult,
  type TableCommand,
  type TableIssue,
} from '@ted/core';
import { messageOfError, type Message } from './notification';
import type { DocumentRef, LocatedIssue, Ports, ViewId } from './ports';
import { viewIdOf, Views, type View } from './views';

/**
 * 表の編集の手順（アプリケーション）。core の EditSession の操作を呼び、結果を状態バーの通知（ID と値）と描き直しの要否に直す。
 * 規則（操作の対象の列、操作後のカーソル、取り消しの履歴）は持たない。それは EditSession が守る。
 * vscode に依存させないのは、拡張ホストなしでテストから直接呼ぶため。
 * 下の関数は TableEditingService の部品。ビューのうち編集セッションと色付けだけを読み書きする。
 * 戻り値の boolean は、描き直しが要るかどうか。status は状態バーへの通知（文にするのは表示する側）。
 */

/** 列バッファの持ち主（ビューの間で共有する。空の配列は「コピーした列が無い」） */
export interface ColumnBufferHolder {
  current: ColumnBuffer;
}

/** 新しい編集セッションに替える。表が変わったときだけ、書き戻しを試みたあとの色付けを消す */
function adopt(state: View, session: EditSession): void {
  if (!state.session.table.equals(session.table)) state.highlight = false;
  state.session = session;
}

/**
 * 行と列の構造操作、列操作、配置を適用する（発火元は Webview の keydown・パレット・利用者のキーバインド）。
 * 列のコピーは表を変えないので描き直さない。ほかの操作は、表が変わらなくても描き直す。拒否は何も変えない
 */
function applyCommand(
  state: View,
  command: TableCommand,
  buffer: ColumnBufferHolder,
  status: (message: Message) => void
): boolean {
  const before = state.session;
  let result: CommandResult;
  try {
    result = before.apply(command, buffer.current);
  } catch (e) {
    status(messageOfError(e));
    return false;
  }
  if (result.kind === 'rejected') {
    status({ id: result.reason, params: result.params });
    return false;
  }
  switch (command) {
    case 'copyColumns':
      buffer.current = result.buffer;
      status({ id: 'columnsCopied', params: { count: result.buffer.length } });
      return false;
    case 'cutColumns':
      buffer.current = result.buffer;
      status({ id: 'columnsCut', params: { count: result.buffer.length } });
      break;
    case 'pasteColumns':
      status({ id: 'columnsPasted', params: { count: buffer.current.length } });
      break;
    case 'clearColumns':
      status(
        result.session.table.isEmpty
          ? { id: 'allCellsCleared' }
          : { id: 'columnsCleared', params: { count: before.selection?.columns.length ?? 1 } }
      );
      break;
    default:
      break;
  }
  adopt(state, result.session);
  return true;
}

/** 取り消し */
function undo(state: View, status: (message: Message) => void): boolean {
  if (!state.session.canUndo) {
    status({ id: 'nothingToUndo' });
    return false;
  }
  adopt(state, state.session.undo());
  return true;
}

/** やり直し */
function redo(state: View, status: (message: Message) => void): boolean {
  if (!state.session.canRedo) {
    status({ id: 'nothingToRedo' });
    return false;
  }
  adopt(state, state.session.redo());
  return true;
}

/** セルの値を確定する。カーソルは Webview 側の写しを尊重する（確定後の移動は先に cursor で届いている）。呼び出し側は毎回描き直す */
function setCell(state: View, position: CellPosition, value: string): void {
  adopt(state, state.session.setCell(position, value));
}

/**
 * クリップボードの表を、現在のセルを左上として貼り込む（Webview の paste イベントとパレットの ted.pasteClipboard が共用）。
 * 解釈は core の fromHtmlTable（HTML 形式）を先に試し、null なら fromTsv。
 * html は Webview の paste イベントだけが運ぶ（パレット経由は vscode.env.clipboard がテキストのみのため TSV だけ）。
 * 列の範囲は変えない（列の数が変われば、EditSession と Webview の両方の規則で解除される）
 */
function paste(state: View, text: string, html: string | undefined, status: (message: Message) => void): boolean {
  const fromHtml = html !== undefined && html !== '' ? fromHtmlTable(html) : null;
  const block = fromHtml ?? fromTsv(text);
  if (block.length === 0) {
    status({ id: 'nothingToPaste' });
    return false;
  }
  const before = state.session.table;
  let result: PasteResult;
  try {
    result = state.session.paste(state.session.cursor, block);
  } catch (e) {
    status(messageOfError(e));
    return false;
  }
  if (result.kind === 'rejected') {
    status({ id: result.reason, params: result.params });
    return false;
  }
  adopt(state, result.session);
  const after = result.session.table;
  const params = {
    height: block.length,
    width: block[0]?.length ?? 0,
    rows: after.rowCount,
    columns: after.columnCount,
    ...(fromHtml !== null ? { source: 'html' } : {}),
  };
  const grown = after.rowCount > before.rowCount || after.columnCount > before.columnCount;
  status({ id: grown ? 'blockPastedAndGrown' : 'blockPasted', params });
  return true;
}

/**
 * 表の編集のユースケース（docs/glossary.md の「表の編集のユースケース」）。
 * 表を開く・操作する・貼り付ける・書き戻す・文書の変更に追随する・閉じるときに確かめる、の手順を進める。
 * 規則は core の「表の編集」と「文書の中の表」に任せ、外の世界とはポートを通してだけやり取りする。
 * 通知は文を持たず、ID と値で通知のポートへ渡す。
 */
export class TableEditingService {
  constructor(
    private readonly ports: Ports,
    private readonly views: Views = new Views(),
    /** 列バッファの持ち主（ビューの間で共有し、保存しない） */
    private readonly buffer: ColumnBufferHolder = { current: [] }
  ) {}

  // --- 表を開く ---

  /** アクティブなエディタのカーソルの行で開く（コマンドを引数なしで実行したとき） */
  openTableAtCursor(): void {
    const cursor = this.ports.document.activeCursor();
    if (cursor === undefined || !cursor.isMarkdown) {
      this.status({ id: 'notMarkdown' });
      return;
    }
    this.openTable(cursor.document, cursor.line);
  }

  /** その行の表を開く。表が無ければ新しい表、対象外の表の上なら理由を伝えて開かない */
  openTable(document: DocumentRef, line: number): void {
    const text = this.ports.document.peek(document);
    if (text === undefined) {
      this.status({ id: 'documentNotOpen' });
      return;
    }
    const found = findTableAtLine(text, line);
    if (found === null) {
      // 見えている表の上で実行したのに空の新しい表を差し込むと分かりにくいので、理由を伝えて何もしない
      if (looksLikeUnsupportedTable(text, line)) {
        this.status({ id: 'unsupportedTable' });
        return;
      }
      this.open(document, newOrigin(line), Table.empty(), 0);
      return;
    }
    this.open(document, originAt(found, found.table), found.table, tableNumber(text, found.startLine));
  }

  /** その行から始まる表のビューが開いているか（CodeLens の文言に使う） */
  isOpen(document: DocumentRef, startLine: number): boolean {
    return this.views.isOpen(document, startLine);
  }

  private open(document: DocumentRef, origin: Origin, table: Table, number: number): void {
    const id = viewIdOf(document, origin);
    const exist = this.views.get(id);
    if (exist !== undefined && !exist.disposed) {
      this.ports.view.reveal(id);
      return;
    }
    const view: View = {
      id,
      document,
      origin,
      tableNumber: number,
      session: EditSession.open(table),
      highlight: false,
      conflict: false,
      applying: false,
      editing: false,
      issues: [],
      closing: false,
      disposed: false,
    };
    this.views.add(view);
    this.ports.view.open(id, document, number, table);
    this.ports.view.openViewsChanged();
  }

  // --- 編集 ---

  /** 格子を描き直す（Webview の読み込みが終わったとき） */
  render(id: ViewId): void {
    const view = this.live(id);
    if (view !== undefined) this.renderView(view);
  }

  /**
   * 行と列の構造操作・列操作・配置を適用する（発火元は Webview の keydown）。
   * 編集中かどうかは Webview が同期的に判定して送らないため、ここでは見ない
   * （view.editing は非同期に届くので、食い違うと操作が黙って落ちる）
   */
  applyCommand(id: ViewId, command: TableCommand): void {
    const view = this.live(id);
    if (view === undefined) return;
    if (applyCommand(view, command, this.buffer, (m) => this.status(m))) this.renderView(view);
  }

  /** パレット・利用者のキーバインドからの入口。Webview を経由しないので、ここだけは編集中の写しで守る */
  applyCommandFromPalette(id: ViewId, command: TableCommand): void {
    const view = this.live(id);
    if (view === undefined || this.busy(view)) return;
    this.applyCommand(id, command);
  }

  /** カーソルと列の範囲の写し（表の中に収め、列の範囲は表の中の列だけを採る） */
  moveCursor(id: ViewId, position: CellPosition, columns: readonly number[] | null): void {
    const view = this.live(id);
    if (view === undefined) return;
    view.session = view.session.moveCursor(position, columns);
  }

  /** セルの値を確定する。カーソルは Webview 側の写しを尊重する（確定後の移動は先に届いている） */
  setCell(id: ViewId, position: CellPosition, value: string): void {
    const view = this.live(id);
    if (view === undefined) return;
    setCell(view, position, value);
    this.renderView(view);
  }

  undo(id: ViewId): void {
    const view = this.live(id);
    if (view !== undefined && undo(view, (m) => this.status(m))) this.renderView(view);
  }

  redo(id: ViewId): void {
    const view = this.live(id);
    if (view !== undefined && redo(view, (m) => this.status(m))) this.renderView(view);
  }

  /** セルの編集の開始・終了（VS Code の when 句の ted.editing に写す） */
  setEditing(id: ViewId, active: boolean): void {
    const view = this.live(id);
    if (view === undefined) return;
    view.editing = active;
    this.ports.view.setEditing(active);
  }

  /**
   * ビューが非アクティブになった。Webview 側も編集中のまま取り残されないよう確定させる。
   * ウィンドウが切り替わると入力欄の blur が発火しないことがあり、放置すると行と列のキーが効かなくなる
   */
  deactivated(id: ViewId): void {
    const view = this.live(id);
    if (view === undefined || !view.editing) return;
    view.editing = false;
    this.ports.view.setEditing(false);
    this.ports.view.endEdit(view.id);
  }

  // --- クリップボード ---

  /**
   * 列の範囲（列の全行）か現在のセルを、クリップボードへ書く。
   * 2 セル以上は toTsv（Excel が受け取れる形）、1 セルだけは toSingleCellText（改行を <br> にした素の値）
   */
  copy(id: ViewId): void {
    const view = this.live(id);
    if (view === undefined) return;
    const { table, cursor, selection } = view.session;
    if (selection !== null) {
      const picked = table.extractColumns(selection);
      const rows = table.rows.map((_, r) => picked.map((col) => col.cells[r] ?? ''));
      const single = rows.length === 1 && rows[0]!.length === 1;
      void this.ports.clipboard.writeText(single ? toSingleCellText(rows[0]![0] ?? '') : toTsv(rows));
      this.status(single ? { id: 'cellCopied' } : { id: 'columnsCopiedToClipboard', params: { count: picked.length } });
      return;
    }
    void this.ports.clipboard.writeText(toSingleCellText(table.cellAt(cursor)));
    this.status({ id: 'cellCopied' });
  }

  copyFromPalette(id: ViewId): void {
    const view = this.live(id);
    if (view === undefined || this.busy(view)) return;
    this.copy(id);
  }

  /**
   * クリップボードの表を貼り込む。貼り付け先は Webview が送ってきた位置（順序に依存しないよう明示で受ける）。
   * 先にカーソルを移すので、貼り付けが拒否されてもカーソルは移ったまま。列の範囲はいまのまま
   */
  paste(id: ViewId, position: CellPosition, text: string, html?: string): void {
    const view = this.live(id);
    if (view === undefined) return;
    view.session = view.session.moveCursor(position, view.session.selection?.columns ?? null);
    this.pasteText(view, text, html);
  }

  /** パレットからの貼り付け。Webview の paste イベントを経由しないので、クリップボードを読む（テキストだけ） */
  async pasteFromPalette(id: ViewId): Promise<void> {
    const view = this.live(id);
    if (view === undefined || this.busy(view)) return;
    const text = await this.ports.clipboard.readText();
    if (!view.disposed) this.pasteText(view, text);
  }

  private pasteText(view: View, text: string, html?: string): void {
    if (paste(view, text, html, (m) => this.status(m))) this.renderView(view);
  }

  // --- 書き戻しと閉じる ---

  /** 書き戻す。close が真なら、書き戻せたあとにビューを閉じる */
  async save(id: ViewId, close: boolean): Promise<void> {
    const view = this.live(id);
    if (view === undefined) return;
    const ok = await this.writeBack(view);
    if (!ok || !close || view.disposed) return;
    view.closing = true;
    this.ports.view.close(view.id);
  }

  /** ビューが閉じられた。書き戻していない変更があれば、確かめる（黙って捨てない） */
  async closed(id: ViewId): Promise<void> {
    const view = this.views.get(id);
    if (view === undefined) return;
    view.disposed = true;
    this.views.remove(view.id);
    this.ports.diagnostics.clear(view.document, view.id);
    this.ports.view.openViewsChanged();
    if (view.editing) {
      view.editing = false;
      this.ports.view.setEditing(false);
    }
    if (view.closing || !view.session.isDirty) return;
    const pick = await this.ports.notifier.confirmUnsaved();
    if (pick === 'discard') return;
    if (pick === 'writeBack' && (await this.writeBack(view))) return;
    this.reopen(view);
  }

  /** 編集セッションを保ったまま、ビューを作り直す（書き戻せなかった / ビューに戻る） */
  private reopen(view: View): void {
    view.disposed = false;
    view.closing = false;
    this.views.add(view);
    this.ports.view.open(view.id, view.document, view.tableNumber, view.session.table);
    this.ports.view.openViewsChanged();
  }

  /** 検査 → 再照合 → 最小差分の書き戻し。書き戻せたら true */
  private async writeBack(view: View): Promise<boolean> {
    const issues = inspect(view.session.table);
    view.issues = issues;
    const errors = errorsOf(issues);
    if (errors.length > 0) {
      view.highlight = true;
      this.publishDiagnostics(view, issues, undefined);
      this.renderView(view);
      this.ports.notifier.toast(view.id, { id: 'hasErrors', params: { count: errors.length } });
      return false;
    }

    const snapshot = await this.ports.document.read(view.document);
    if (snapshot === undefined) {
      this.ports.notifier.toast(view.id, { id: 'documentUnreadable' });
      return false;
    }

    const plan = planWriteBack(snapshot.text, view.origin, formatTable(view.session.table), snapshot.eol);
    if (plan.kind === 'stale') {
      view.conflict = true;
      this.renderView(view);
      this.ports.notifier.toast(view.id, { id: 'originNotFound' });
      return false;
    }

    let text: string | undefined = snapshot.text;
    if (plan.kind === 'edit') {
      view.applying = true;
      let applied = false;
      try {
        applied = await this.ports.document.replace(view.document, plan.start, plan.end, plan.text);
      } finally {
        view.applying = false;
      }
      if (!applied) {
        this.ports.notifier.toast(view.id, { id: 'writeBackFailed' });
        return false;
      }
      if (snapshot.isClean) await this.ports.document.save(view.document);
      // 保存で外部の整形拡張（Markdown All in One の表整形・Prettier 等）が表を組み直すことがあるため、
      // 置き換えと保存のあとの文書を読み直す
      text = (await this.ports.document.read(view.document))?.text;
    }

    view.origin = originAfterWriteBack(plan, view.session.table);
    // 実際の文書から取り直して追跡情報を最新にする（次の再照合を速い経路で通す）
    if (text !== undefined) this.refreshOrigin(view, text);
    const id = viewIdOf(view.document, view.origin);
    if (id !== view.id) {
      const from = view.id;
      this.views.rekey(view, id);
      this.ports.view.rekey(from, id);
    }
    if (view.tableNumber === 0 && view.origin.kind === 'existing' && text !== undefined) {
      view.tableNumber = tableNumber(text, view.origin.startLine);
    }
    view.session = view.session.markSaved();
    view.conflict = false;
    view.highlight = false;
    this.publishDiagnostics(view, issues, text);
    this.renderView(view);
    this.ports.notifier.toast(view.id, { id: plan.kind === 'noop' ? 'noChange' : 'writtenBack' });
    this.ports.view.openViewsChanged();
    return true;
  }

  // --- 文書の変更への追随 ---

  /**
   * 文書が変わった。その文書の既存の表のビューで、行を追随させ、表に重なる変更は衝突にする。
   * 文書のテキストは、追随するビューがあるときだけ 1 回読む（打鍵のたびに文書全体を読まないため）
   */
  documentChanged(document: DocumentRef, readText: () => string, changes: readonly LineChange[]): void {
    if (changes.length === 0) return;
    let text: string | undefined = undefined;
    for (const view of this.views.values()) {
      if (view.document !== document || view.applying || view.origin.kind !== 'existing') continue;
      for (const change of changes) {
        const shifted = shiftTracked(view.origin, change);
        view.origin = shifted.origin;
        if (shifted.conflict) view.conflict = true;
      }
      // 表に重なる変更でも、内容が同じなら体裁の変更（整形の拡張・自動保存）として吸収する
      text ??= readText();
      this.refreshOrigin(view, text);
      this.renderView(view);
    }
  }

  /**
   * 追跡している表を文書から取り直す（位置と元のテキストを最新にする）。
   * 体裁だけが変わった場合（外部の整形の拡張）はここで吸収でき、衝突も下ろせる。
   * 見つからない場合は追跡情報を変えない（書き戻すときに、特定できないことを利用者へ伝える）
   */
  private refreshOrigin(view: View, text: string): void {
    if (view.origin.kind !== 'existing') return;
    const location = relocate(text, view.origin);
    if (location === null) return;
    view.origin = originAt(location, view.origin.table);
    view.conflict = false;
  }

  // --- 問題パネル ---

  /**
   * 指摘を問題パネルに出す。文書に元の表が残っていればそのセルを指し、
   * 見つからない・対応が取れないときは表の先頭行（新しい表は挿入する行）の 0 桁を指す
   */
  private publishDiagnostics(view: View, issues: readonly TableIssue[], text: string | undefined): void {
    const fallbackLine = view.origin.kind === 'new' ? view.origin.line : view.origin.startLine;
    const location =
      issues.length > 0 && text !== undefined && view.origin.kind === 'existing' ? relocate(text, view.origin) : null;
    const located: LocatedIssue[] = [];
    for (const issue of issues) {
      for (const cell of issue.cells) {
        const range = location === null ? null : cellRangeAt(location, cell);
        located.push(
          range === null
            ? { issue, line: fallbackLine, startColumn: 0, endColumn: 0 }
            : { issue, line: range.line, startColumn: range.start, endColumn: range.end }
        );
      }
    }
    this.ports.diagnostics.publish(view.document, view.id, located);
  }

  // --- 共通 ---

  private live(id: ViewId): View | undefined {
    const view = this.views.get(id);
    return view === undefined || view.disposed ? undefined : view;
  }

  /** セルの編集中なら、理由を伝えて true（パレットからの入口だけで使う） */
  private busy(view: View): boolean {
    if (!view.editing) return false;
    this.status({ id: 'busyEditing' });
    return true;
  }

  private renderView(view: View): void {
    if (view.disposed) return;
    view.issues = inspect(view.session.table);
    this.ports.view.render(view.id, view.session.table, view.issues, view.highlight, view.session.cursor);
  }

  private status(message: Message): void {
    this.ports.notifier.status(message);
  }
}

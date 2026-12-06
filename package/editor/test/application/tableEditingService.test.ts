import { EditSession, formatTable, Table, type CellPosition, type ColumnData } from '@ted/core';
import { describe, expect, it } from 'vitest';
import type { DocumentRef, ViewId } from '../../src/application/ports';
import { TableEditingService, type ColumnBufferHolder } from '../../src/application/tableEditingService';
import { viewIdOf, Views, type View } from '../../src/application/views';
import { fakes, type Fakes } from './fakes';

// 表の編集のユースケースの、いまの動き（状態バーの文言、描き直しの要否、色付け、列バッファの持ち主）を固定する。
// 表、カーソル、履歴、列の範囲の規則は、core の editSession.test.ts が確かめる（ここには各節の代表だけを残す）。
// core は本物を使い、偽物にするのはポートだけ（test/application/fakes.ts）。
// 状態バーへの通知は、偽物の通知のポートが文言の対応表で文にして貯める。

/** 見出し行 + 2 行 × 3 列。配置は A:left、B:center、C:none */
function table(): Table {
  return Table.create(
    [
      ['h1', 'h2', 'h3'],
      ['a1', 'a2', 'a3'],
      ['b1', 'b2', 'b3'],
    ],
    ['left', 'center', 'none']
  );
}

const DOC = 'file:///work/tables.md' as DocumentRef;

interface StateOptions {
  table?: Table;
  cursor?: CellPosition;
  selection?: number[] | null;
  highlight?: boolean;
}

/**
 * 表だけの文書で表を開き、カーソルと列の範囲を移した状態。色付けは既定で付いている（消えるかを確かめるため）。
 * 操作のメソッドは、描き直し（ViewPort.render）が呼ばれたかを返す（いままでの関数の戻り値と同じ意味）
 */
class Harness {
  readonly f: Fakes = fakes();
  readonly views = new Views();
  readonly holder: ColumnBufferHolder = { current: [] };
  readonly service = new TableEditingService(this.f.ports, this.views, this.holder);
  readonly id: ViewId;

  constructor(over: StateOptions) {
    this.f.document.texts.set(DOC, formatTable(over.table ?? table()));
    this.service.openTable(DOC, 0);
    this.id = this.f.view.opened[0]!.view;
    this.service.moveCursor(this.id, over.cursor ?? { row: 1, column: 1 }, over.selection ?? null);
    this.view.highlight = over.highlight ?? true;
  }

  get view(): View {
    return this.views.get(this.id)!;
  }

  get session(): EditSession {
    return this.view.session;
  }

  get highlight(): boolean {
    return this.view.highlight;
  }

  set highlight(value: boolean) {
    this.view.highlight = value;
  }

  /** 状態バーに出た文 */
  get messages(): string[] {
    return this.f.notifier.statuses;
  }

  private rendered(run: () => void): boolean {
    const before = this.f.view.renders.length;
    run();
    return this.f.view.renders.length > before;
  }

  /** 操作を適用する。buffer を渡したときは、列バッファをその中身にしてから操作し、操作後の中身を書き戻す */
  apply(command: Parameters<TableEditingService['applyCommand']>[1], buffer?: ColumnBufferHolder): boolean {
    if (buffer !== undefined) this.holder.current = buffer.current;
    const result = this.rendered(() => this.service.applyCommand(this.id, command));
    if (buffer !== undefined) buffer.current = this.holder.current;
    return result;
  }

  undo(): boolean {
    return this.rendered(() => this.service.undo(this.id));
  }

  redo(): boolean {
    return this.rendered(() => this.service.redo(this.id));
  }

  setCell(position: CellPosition, value: string): void {
    this.service.setCell(this.id, position, value);
  }

  /** 現在のセルへ貼り付ける */
  paste(text: string, html: string | undefined): boolean {
    return this.rendered(() => this.service.paste(this.id, this.session.cursor, text, html));
  }
}

function state(over: StateOptions = {}): Harness {
  return new Harness(over);
}

function emptyBuffer(): ColumnBufferHolder {
  return { current: [] };
}

describe('列の追加（insertColumnRight / insertColumnLeft）', () => {
  it('insertColumnRight は現在の列の右に空の列を入れ、追加した列へ移る', () => {
    const s = state();
    expect(s.apply('insertColumnRight', emptyBuffer())).toBe(true);
    expect(s.session.table.rows[1]).toEqual(['a1', 'a2', '', 'a3']);
    expect(s.session.table.alignments).toEqual(['left', 'center', 'none', 'none']);
    expect(s.session.cursor).toEqual({ row: 1, column: 2 });
  });
});

describe('列のコピー（copyColumns）', () => {
  it('列の範囲が無いときは、現在の列を配置ごと列バッファに入れ、表と履歴は変えない', () => {
    const s = state();
    const buffer = emptyBuffer();
    const { messages } = s;
    expect(s.apply('copyColumns', buffer)).toBe(false);
    expect(buffer.current).toEqual([{ cells: ['h2', 'a2', 'b2'], alignment: 'center' }]);
    expect(s.session.table).toEqual(table());
    expect(s.session.canUndo).toBe(false);
    expect(messages).toEqual(['列を 1 列コピーしました']);
  });

  it('列の範囲があるときは、範囲の列を左から順に入れる', () => {
    const s = state({ selection: [2, 0] });
    const buffer = emptyBuffer();
    const { messages } = s;
    s.apply('copyColumns', buffer);
    expect(buffer.current.map((c) => c.cells[0])).toEqual(['h1', 'h3']);
    expect(messages).toEqual(['列を 2 列コピーしました']);
  });
});

describe('列の貼り付け（pasteColumns）', () => {
  const col: ColumnData = { cells: ['x0', 'x1', 'x2'], alignment: 'right' };

  it('現在の列の左に貼り付け、貼り付けた先頭の列へ移る', () => {
    const s = state();
    const { messages } = s;
    expect(s.apply('pasteColumns', { current: [col] })).toBe(true);
    expect(s.session.table.rows[1]).toEqual(['a1', 'x1', 'a2', 'a3']);
    expect(s.session.table.alignments).toEqual(['left', 'right', 'center', 'none']);
    expect(s.session.cursor).toEqual({ row: 1, column: 1 });
    expect(messages).toEqual(['列を 1 列貼り付けました']);
  });

  it('列バッファが空のときは拒否し、表と履歴を変えない', () => {
    const s = state();
    const { messages } = s;
    expect(s.apply('pasteColumns', emptyBuffer())).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(s.session.canUndo).toBe(false);
    expect(messages).toEqual(['先に Ctrl+Shift+C で列をコピーしてから実行します']);
  });

  it('列の範囲が空の配列のときは、範囲が無いものとして貼り付ける', () => {
    const s = state({ selection: [] });
    const { messages } = s;
    expect(s.apply('pasteColumns', { current: [col] })).toBe(true);
    expect(s.session.table.rows[1]).toEqual(['a1', 'x1', 'a2', 'a3']);
    expect(messages).toEqual(['列を 1 列貼り付けました']);
  });

  it('列の範囲があるときは拒否する', () => {
    const s = state({ selection: [1] });
    const { messages } = s;
    expect(s.apply('pasteColumns', { current: [col] })).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(messages).toEqual(['列の範囲指定中は貼り付けできません（ESC で解除）']);
  });

  it('行数が違う列は拒否し、core の文言を出す', () => {
    const s = state();
    const { messages } = s;
    const short: ColumnData = { cells: ['y0', 'y1'], alignment: 'none' };
    expect(s.apply('pasteColumns', { current: [short] })).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(s.session.canUndo).toBe(false);
    expect(messages).toEqual(['行数が違う表からの貼り付けはできません（コピー元 2 行 / この表 3 行）']);
  });
});

describe('列の切り取り（cutColumns）', () => {
  it('現在の列を消して列バッファに入れ、カーソルはその位置のまま', () => {
    const s = state();
    const buffer = emptyBuffer();
    const { messages } = s;
    expect(s.apply('cutColumns', buffer)).toBe(true);
    expect(s.session.table.rows[1]).toEqual(['a1', 'a3']);
    expect(buffer.current).toEqual([{ cells: ['h2', 'a2', 'b2'], alignment: 'center' }]);
    expect(s.session.cursor).toEqual({ row: 1, column: 1 });
    expect(messages).toEqual(['列を 1 列切り取りました（Ctrl+Shift+V で貼り付け・Ctrl+Z で戻せます）']);
  });

  it('最後の 1 列は拒否し、列バッファを変えない', () => {
    const s = state({ table: Table.create([['h'], ['v']], ['none']), cursor: { row: 1, column: 0 } });
    const before = [{ cells: ['k0', 'k1'], alignment: 'left' as const }];
    const buffer: ColumnBufferHolder = { current: before };
    const { messages } = s;
    expect(s.apply('cutColumns', buffer)).toBe(false);
    expect(buffer.current).toBe(before);
    expect(s.session.canUndo).toBe(false);
    expect(messages).toEqual(['最後の列は削除できません']);
  });

  it('範囲がすべての列のときも拒否する', () => {
    const s = state({ selection: [0, 1, 2] });
    const { messages } = s;
    expect(s.apply('cutColumns', emptyBuffer())).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(messages).toEqual(['最後の列は削除できません']);
  });
});

describe('行の挿入（insertRowAbove / insertRowBelow）', () => {
  it('見出し行で insertRowAbove を押すと、拒否せず 2 行目に入る', () => {
    const s = state({ cursor: { row: 0, column: 2 } });
    const { messages } = s;
    expect(s.apply('insertRowAbove', emptyBuffer())).toBe(true);
    expect(s.session.table.rows.map((r) => r[0])).toEqual(['h1', '', 'a1', 'b1']);
    expect(s.session.cursor).toEqual({ row: 1, column: 2 });
    expect(messages).toEqual([]);
  });
});

describe('行の削除（deleteRow）', () => {
  it('見出し行は拒否し、表と履歴を変えない', () => {
    const s = state({ cursor: { row: 0, column: 0 } });
    const { messages } = s;
    expect(s.apply('deleteRow', emptyBuffer())).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(s.session.canUndo).toBe(false);
    expect(messages).toEqual(['見出し行（1 行目）は削除できません']);
  });
});

describe('配置（alignLeft / alignCenter / alignRight）', () => {
  it('押したキーの配置にし、カーソルは動かない', () => {
    const s = state({ cursor: { row: 2, column: 2 } });
    expect(s.apply('alignRight', emptyBuffer())).toBe(true);
    expect(s.session.table.alignments).toEqual(['left', 'center', 'right']);
    expect(s.session.cursor).toEqual({ row: 2, column: 2 });
  });
});

describe('列を空にする（clearColumns）', () => {
  it('現在の列の全セル（見出し行を含む）を空にし、配置は残す', () => {
    const s = state();
    const { messages } = s;
    s.apply('clearColumns', emptyBuffer());
    expect(s.session.table.rows.map((r) => r[1])).toEqual(['', '', '']);
    expect(s.session.table.alignments).toEqual(['left', 'center', 'none']);
    expect(s.session.cursor).toEqual({ row: 1, column: 1 });
    expect(messages).toEqual(['列を 1 列空にしました（Ctrl+Z で戻せます）']);
  });

  it('列の範囲があるときは、範囲の列の数を伝える', () => {
    const s = state({ selection: [0, 1] });
    const { messages } = s;
    expect(s.apply('clearColumns', emptyBuffer())).toBe(true);
    expect(s.session.table.rows.map((r) => r[2])).toEqual(['h3', 'a3', 'b3']);
    expect(messages).toEqual(['列を 2 列空にしました（Ctrl+Z で戻せます）']);
  });

  it('すべてのセルが空になったときは、書き戻せないことを伝える', () => {
    const s = state({ selection: [0, 1, 2] });
    const { messages } = s;
    s.apply('clearColumns', emptyBuffer());
    expect(s.session.table.rows.every((row) => row.every((v) => v === ''))).toBe(true);
    expect(messages).toEqual(['すべてのセルが空です（1 セル以上に値を入れないと書き戻せません）']);
  });
});

describe('描き直しと色付け', () => {
  it('表が変わらない操作でも、applyCommand は描き直しを求め、履歴には積まない', () => {
    const s = state();
    // 1 回目で列 B が空になる。2 回目は表が変わらない
    expect(s.apply('clearColumns', emptyBuffer())).toBe(true);
    expect(s.session.canUndo).toBe(true);
    expect(s.apply('clearColumns', emptyBuffer())).toBe(true);
    expect(s.session.undo().canUndo).toBe(false);
  });

  it('表が変わると、指摘の色付けを消す', () => {
    const s = state();
    s.apply('insertRowBelow', emptyBuffer());
    expect(s.highlight).toBe(false);
  });

  it('拒否されたときは、指摘の色付けを残す', () => {
    const s = state({ cursor: { row: 0, column: 0 } });
    s.apply('deleteRow', emptyBuffer());
    expect(s.highlight).toBe(true);
  });

  it('TableError でない例外は、その文を状態バーに出し、何も変えない', () => {
    // core は本物のまま、渡す列バッファの側で想定していない例外を起こす
    const badColumn = new Proxy({ cells: [], alignment: 'none' } as ColumnData, {
      get: () => {
        throw new RangeError('想定していない例外');
      },
    });
    const s = state();
    const before = s.session;
    const { messages } = s;
    expect(s.apply('pasteColumns', { current: [badColumn] })).toBe(false);
    expect(s.session).toBe(before);
    expect(s.highlight).toBe(true);
    expect(messages).toEqual(['想定していない例外']);
  });
});

describe('取り消しとやり直し（undo / redo）', () => {
  it('取り消すと前の表とカーソルに戻り、やり直すと操作後に戻る', () => {
    const s = state({ cursor: { row: 2, column: 0 } });
    s.apply('insertRowBelow', emptyBuffer());
    const after = s.session;
    s.highlight = true;

    expect(s.undo()).toBe(true);
    expect(s.session.table).toEqual(table());
    expect(s.session.cursor).toEqual({ row: 2, column: 0 });
    expect(s.highlight).toBe(false);
    expect(s.session.canRedo).toBe(true);

    s.highlight = true;
    expect(s.redo()).toBe(true);
    expect(s.session.table).toEqual(after.table);
    expect(s.session.cursor).toEqual(after.cursor);
    expect(s.highlight).toBe(false);
    expect(s.session.canUndo).toBe(true);
  });

  it('書き戻しを試みたあと（色付けあり）に取り消すと、色付けを消す（履歴の隣り合う表は必ず違うので、取り消しは必ず表を変える）', () => {
    const s = state({ highlight: false });
    s.setCell({ row: 1, column: 0 }, 'x');
    s.setCell({ row: 1, column: 0 }, 'y');
    s.highlight = true; // 書き戻しがエラーで止まり、色付けが付いた状態
    expect(s.undo()).toBe(true);
    expect(s.session.table.rows[1]?.[0]).toBe('x');
    expect(s.highlight).toBe(false);
    s.highlight = true;
    expect(s.redo()).toBe(true);
    expect(s.session.table.rows[1]?.[0]).toBe('y');
    expect(s.highlight).toBe(false);
  });

  it('取り消しの履歴が空なら、何も変えずに伝える', () => {
    const s = state();
    const { messages } = s;
    expect(s.undo()).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(s.highlight).toBe(true);
    expect(messages).toEqual(['これ以上戻せません']);
  });

  it('やり直しの履歴が空なら、何も変えずに伝える', () => {
    const s = state();
    const { messages } = s;
    expect(s.redo()).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(messages).toEqual(['やり直せる操作はありません']);
  });
});

describe('セルの値（setCell）', () => {
  it('値を正規化して入れ、履歴に積み、カーソルは状態のまま、色付けを消す', () => {
    const cursor: CellPosition = { row: 2, column: 2 };
    const s = state({ cursor });
    s.setCell({ row: 1, column: 0 }, '  新しい値\r\n2 行目  ');
    expect(s.session.table.rows[1]?.[0]).toBe('新しい値\n2 行目');
    expect(s.session.canUndo).toBe(true);
    expect(s.session.cursor).toEqual(cursor);
    expect(s.highlight).toBe(false);
  });
});

describe('貼り付け（paste）', () => {
  it('現在のセルを左上として上書きし、表が広がらなければそう伝える', () => {
    const s = state({ cursor: { row: 1, column: 0 } });
    const { messages } = s;
    expect(s.paste('p\tq\r\nr\ts', undefined)).toBe(true);
    expect(s.session.table.rows).toEqual([
      ['h1', 'h2', 'h3'],
      ['p', 'q', 'a3'],
      ['r', 's', 'b3'],
    ]);
    expect(s.session.cursor).toEqual({ row: 1, column: 0 });
    expect(s.session.canUndo).toBe(true);
    expect(messages).toEqual(['2 行 × 2 列を貼り付けました（Ctrl+Z で戻せます）']);
  });

  it('はみ出す分の行と列を足し、新しい大きさを伝える', () => {
    const s = state({ cursor: { row: 2, column: 2 } });
    const { messages } = s;
    s.paste('p\tq\nr\ts', undefined);
    expect(s.session.table.rows.length).toBe(4);
    expect(s.session.table.alignments).toEqual(['left', 'center', 'none', 'none']);
    expect(s.session.table.rows[3]).toEqual(['', '', 'r', 's']);
    expect(messages).toEqual(['2 行 × 2 列を貼り付けました（表は 4 行 × 4 列になりました）']);
  });

  it('HTML の表があれば、テキストより先にそれを読む', () => {
    const s = state({ cursor: { row: 1, column: 1 } });
    const { messages } = s;
    const html = '<table><tr><td>H1</td><td>H2</td></tr></table>';
    s.paste('ignored', html);
    expect(s.session.table.rows[1]).toEqual(['a1', 'H1', 'H2']);
    expect(messages).toEqual(['1 行 × 2 列を貼り付けました（HTML 形式・Ctrl+Z で戻せます）']);
  });

  it('HTML が表でないときは、テキストを TSV として読む', () => {
    const s = state({ cursor: { row: 1, column: 0 } });
    const { messages } = s;
    s.paste('p\tq', '<p>表ではない</p>');
    expect(s.session.table.rows[1]).toEqual(['p', 'q', 'a3']);
    expect(messages).toEqual(['1 行 × 2 列を貼り付けました（Ctrl+Z で戻せます）']);
  });

  it('HTML が空文字のときは、テキストを TSV として読む', () => {
    const s = state({ cursor: { row: 1, column: 0 } });
    const { messages } = s;
    s.paste('p\tq', '');
    expect(s.session.table.rows[1]).toEqual(['p', 'q', 'a3']);
    expect(messages).toEqual(['1 行 × 2 列を貼り付けました（Ctrl+Z で戻せます）']);
  });

  it('貼り付けると、指摘の色付けを消す', () => {
    const s = state();
    s.paste('z', undefined);
    expect(s.highlight).toBe(false);
  });

  it('貼り付けるものが無いときは、何も変えずに伝える', () => {
    const s = state();
    const { messages } = s;
    expect(s.paste('', undefined)).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(s.session.canUndo).toBe(false);
    expect(messages).toEqual(['貼り付けるものがありません']);
  });

  it('上限を超えるときは拒否し、core の文言を出す', () => {
    const s = state({ cursor: { row: 0, column: 0 } });
    const { messages } = s;
    const wide = new Array<string>(101).fill('x').join('\t');
    expect(s.paste(wide, undefined)).toBe(false);
    expect(s.session.table).toEqual(table());
    expect(s.session.canUndo).toBe(false);
    expect(messages).toEqual(['大きすぎて貼り付けられません（1000 行 × 100 列まで）']);
  });
});

// ---------------------------------------------------------------------------
// ここから下は、extension.ts から移した手順（表を開く、書き戻し、文書の変更、閉じる、パレット、コピー）のテスト。
// いまの extension.ts（b9227a6）の動きを、ポートへの呼び出しで固定する。

/** 前置き 2 行のあとに 2 つの表がある文書。表 1 は 2〜4 行目、表 2 は 6〜8 行目 */
const TWO_TABLES = ['intro', '', '| a | b |', '| --- | --- |', '| 1 | 2 |', '', '| c |', '| --- |', '| 3 |'].join('\n');

interface Opened {
  readonly f: Fakes;
  readonly views: Views;
  readonly service: TableEditingService;
  readonly id: ViewId;
  view(): View;
}

/** text の文書の line 行で表を開く */
function openAt(text: string, line: number): Opened {
  const f = fakes();
  const views = new Views();
  const service = new TableEditingService(f.ports, views);
  f.document.texts.set(DOC, text);
  service.openTable(DOC, line);
  const id = f.view.opened[0]!.view;
  return { f, views, service, id, view: () => [...views.values()].find((v) => v.document === DOC) ?? views.get(id)! };
}

describe('表を開く（openTable / openTableAtCursor）', () => {
  it('既存の表を、表の番号と出どころ付きで開く', () => {
    const o = openAt(TWO_TABLES, 8);
    expect(o.f.view.opened).toHaveLength(1);
    expect(o.f.view.opened[0]!.tableNumber).toBe(2);
    expect(o.f.view.opened[0]!.table.rows).toEqual([['c'], ['3']]);
    expect(o.id).toBe(`${DOC}#6`);
    expect(o.view().origin).toMatchObject({ kind: 'existing', startLine: 6, endLine: 8 });
    expect(o.f.view.viewsChanged).toBe(1);
    expect(o.service.isOpen(DOC, 6)).toBe(true);
    expect(o.service.isOpen(DOC, 2)).toBe(false);
  });

  it('表の無い行では、空の新しい表を表の番号 0 で開く', () => {
    const o = openAt(TWO_TABLES, 1);
    expect(o.id).toBe(`${DOC}#new@1`);
    expect(o.f.view.opened[0]!.tableNumber).toBe(0);
    expect(o.f.view.opened[0]!.table.equals(Table.empty())).toBe(true);
    expect(o.view().origin).toEqual({ kind: 'new', line: 1 });
  });

  it('同じ表を二重に開かず、前に出す', () => {
    const o = openAt(TWO_TABLES, 3);
    o.service.openTable(DOC, 4);
    expect(o.f.view.opened).toHaveLength(1);
    expect(o.f.view.revealed).toEqual([o.id]);
  });

  it('引用の中の表の上では、理由を伝えて開かない', () => {
    const f = fakes();
    const service = new TableEditingService(f.ports);
    f.document.texts.set(DOC, ['> | a | b |', '> | --- | --- |', '> | 1 | 2 |'].join('\n'));
    service.openTable(DOC, 0);
    expect(f.view.opened).toHaveLength(0);
    expect(f.notifier.statuses).toEqual(['この表はビューで編集できません（コードブロック・引用・リストの中の表は対象外です）']);
  });

  it('開いていない文書では、理由を伝えて開かない', () => {
    const f = fakes();
    new TableEditingService(f.ports).openTable(DOC, 0);
    expect(f.view.opened).toHaveLength(0);
    expect(f.notifier.statuses).toEqual(['対象の Markdown ファイルを開いてから実行してください']);
  });

  it('アクティブなエディタが Markdown でない・無いときは、理由を伝える', () => {
    const f = fakes();
    const service = new TableEditingService(f.ports);
    service.openTableAtCursor();
    f.document.active = { document: DOC, line: 0, isMarkdown: false };
    service.openTableAtCursor();
    expect(f.view.opened).toHaveLength(0);
    expect(f.notifier.statuses).toEqual(['Markdown ファイルで実行してください', 'Markdown ファイルで実行してください']);
  });

  it('アクティブなエディタが Markdown なら、カーソルの行で開く', () => {
    const f = fakes();
    const service = new TableEditingService(f.ports);
    f.document.texts.set(DOC, TWO_TABLES);
    f.document.active = { document: DOC, line: 4, isMarkdown: true };
    service.openTableAtCursor();
    expect(f.view.opened[0]!.view).toBe(`${DOC}#2`);
    expect(f.view.opened[0]!.tableNumber).toBe(1);
  });

  it('読み込みが終わったら、検査した指摘とカーソル付きで描く（色付けは無し）', () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.render(o.id);
    const last = o.f.view.renders.at(-1)!;
    expect(last.view).toBe(o.id);
    expect(last.highlight).toBe(false);
    expect(last.cursor).toEqual({ row: 0, column: 0 });
    expect(last.issues).toEqual([]);
  });
});

describe('書き戻し（save）', () => {
  it('変更を正準形で書き戻し、保存済みだった文書は保存し、基準の表を更新する', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    await o.service.save(o.id, false);
    expect(o.f.document.texts.get(DOC)).toBe(TWO_TABLES.replace('| 1 | 2 |', '| x | 2 |'));
    expect(o.f.document.saves).toBe(1);
    expect(o.view().session.isDirty).toBe(false);
    expect(o.f.notifier.toasts.map((t) => t.text)).toEqual(['書き戻しました']);
    expect(o.f.view.viewsChanged).toBe(2);
  });

  it('書き戻す前に未保存の変更があった文書は、保存しない', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.f.document.isClean = false;
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    await o.service.save(o.id, false);
    expect(o.f.document.replaced).toHaveLength(1);
    expect(o.f.document.saves).toBe(0);
  });

  it('変更が無ければ、文書を置き換えずにそう伝える', async () => {
    const o = openAt(TWO_TABLES, 2);
    await o.service.save(o.id, false);
    expect(o.f.document.replaced).toHaveLength(0);
    expect(o.f.notifier.toasts.map((t) => t.text)).toEqual(['変更はありません（Markdown はそのままです）']);
  });

  it('エラーがあれば書き戻さず、色付けして問題パネルの表の先頭行に出す', async () => {
    const o = openAt(TWO_TABLES, 6);
    o.service.setCell(o.id, { row: 0, column: 0 }, '');
    o.service.setCell(o.id, { row: 1, column: 0 }, '');
    await o.service.save(o.id, false);
    expect(o.f.document.replaced).toHaveLength(0);
    expect(o.view().highlight).toBe(true);
    expect(o.f.view.renders.at(-1)!.highlight).toBe(true);
    expect(o.f.notifier.toasts.map((t) => t.text)).toEqual(['エラーがあるため書き戻せません（1 件。Ctrl+Shift+M）']);
    const located = o.f.diagnostics.published.get(`${DOC}|${o.id}`)!;
    expect(located.map((l) => [l.issue.rule, l.line, l.startColumn, l.endColumn])).toEqual([['TED001', 6, 0, 0]]);
  });

  it('文書を開けなければ、書き戻さずにそう伝える', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    o.f.document.readFails = true;
    await o.service.save(o.id, false);
    expect(o.f.notifier.toasts.map((t) => t.text)).toEqual(['元の Markdown ファイルを開けません']);
    expect(o.view().session.isDirty).toBe(true);
  });

  it('元の表が見つからなければ、書き戻さずに衝突の印を付けて伝える', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    o.f.document.texts.set(DOC, TWO_TABLES.replace('| 1 | 2 |', '| 9 | 9 |'));
    await o.service.save(o.id, false);
    expect(o.f.document.replaced).toHaveLength(0);
    expect(o.view().conflict).toBe(true);
    expect(o.f.notifier.toasts.map((t) => t.text)).toEqual([
      '元の表が見つかりません（テキスト側で表が書き換えられたか削除されました）。このビューは閉じて開き直してください（閉じるときは「破棄」）',
    ]);
  });

  it('置き換えに失敗したら、そう伝え、基準の表を変えない', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    o.f.document.replaceFails = true;
    await o.service.save(o.id, false);
    expect(o.f.notifier.toasts.map((t) => t.text)).toEqual(['書き戻しに失敗しました']);
    expect(o.view().session.isDirty).toBe(true);
    expect(o.view().applying).toBe(false);
  });

  it('新しい表を書き戻すと、出どころが既存の表になり、鍵と表の番号が付け替わる', async () => {
    const o = openAt(TWO_TABLES, 0);
    const before = o.id;
    o.service.setCell(before, { row: 0, column: 0 }, 'n');
    await o.service.save(before, false);
    const view = o.view();
    expect(view.origin.kind).toBe('existing');
    expect(view.id).toBe(viewIdOf(DOC, view.origin));
    expect(view.id).not.toBe(before);
    expect(o.f.view.rekeys).toEqual([{ from: before, to: view.id }]);
    expect(o.views.get(before)).toBeUndefined();
    expect(o.views.get(view.id)).toBe(view);
    expect(view.tableNumber).toBeGreaterThan(0);
    expect(o.f.notifier.toasts.at(-1)!.view).toBe(view.id);
  });

  it('警告だけなら書き戻し、問題パネルは書き戻した表のセルを指す', async () => {
    const text = ['intro', '', '| x | x |', '| --- | --- |', '| 1 | 2 |'].join('\n');
    const o = openAt(text, 2);
    await o.service.save(o.id, false);
    const located = o.f.diagnostics.published.get(`${DOC}|${o.id}`)!;
    expect(located.map((l) => [l.issue.rule, l.line, l.startColumn, l.endColumn])).toEqual([
      ['TED004', 2, 2, 3],
      ['TED004', 2, 6, 7],
    ]);
  });

  it('保存して閉じるときは、書き戻せたらビューを閉じ、閉じたあとに確認しない', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    await o.service.save(o.id, true);
    expect(o.f.view.closes).toEqual([o.id]);
    await o.service.closed(o.id);
    expect(o.f.notifier.confirms).toBe(0);
  });
});

describe('文書の変更への追随（documentChanged）', () => {
  it('表より上で行が増えたら、行をずらして描き直す', () => {
    const o = openAt(TWO_TABLES, 2);
    const text = 'new1\nnew2\n' + TWO_TABLES;
    o.service.documentChanged(DOC, () => text, [{ startLine: 0, endLine: 0, addedLines: 2 }]);
    expect(o.view().origin).toMatchObject({ kind: 'existing', startLine: 4, endLine: 6 });
    expect(o.view().conflict).toBe(false);
    expect(o.f.view.renders).toHaveLength(1);
  });

  it('表の中身が書き換えられたら、衝突の印を付ける', () => {
    const o = openAt(TWO_TABLES, 2);
    const text = TWO_TABLES.replace('| 1 | 2 |', '| 9 | 9 |');
    o.service.documentChanged(DOC, () => text, [{ startLine: 4, endLine: 4, addedLines: 0 }]);
    expect(o.view().conflict).toBe(true);
  });

  it('体裁だけの変更（列の幅の組み直し）なら、取り直して衝突を下ろす', () => {
    const o = openAt(TWO_TABLES, 2);
    const text = TWO_TABLES.replace('| 1 | 2 |', '|  1 |  2 |');
    o.service.documentChanged(DOC, () => text, [{ startLine: 4, endLine: 4, addedLines: 0 }]);
    expect(o.view().conflict).toBe(false);
    expect(o.view().origin).toMatchObject({ kind: 'existing', raw: text.split('\n').slice(2, 5).join('\n') });
  });

  it('自分の置き換えの途中の変更は、無視する', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    let during: unknown = undefined;
    o.f.document.onReplace = (document, text) => {
      const before = o.view().origin;
      o.service.documentChanged(document, () => text, [{ startLine: 0, endLine: 0, addedLines: 5 }]);
      during = o.view().origin === before;
    };
    await o.service.save(o.id, false);
    expect(during).toBe(true);
  });

  it('ほかの文書と、新しい表のビューは追随しない', () => {
    const o = openAt(TWO_TABLES, 0);
    o.service.documentChanged('file:///other.md' as DocumentRef, () => 'x', [{ startLine: 0, endLine: 0, addedLines: 1 }]);
    o.service.documentChanged(DOC, () => 'x\n' + TWO_TABLES, [{ startLine: 0, endLine: 0, addedLines: 1 }]);
    expect(o.view().origin).toEqual({ kind: 'new', line: 0 });
    expect(o.f.view.renders).toHaveLength(0);
  });

  it('文書のテキストは、追随するビューがあるときだけ 1 回読む', () => {
    const o = openAt(TWO_TABLES, 2);
    let reads = 0;
    const readText = (): string => {
      reads++;
      return 'x\n' + TWO_TABLES;
    };
    o.service.documentChanged('file:///other.md' as DocumentRef, readText, [{ startLine: 0, endLine: 0, addedLines: 1 }]);
    expect(reads).toBe(0);
    o.service.documentChanged(DOC, readText, [{ startLine: 0, endLine: 0, addedLines: 1 }]);
    expect(reads).toBe(1);
  });
});

describe('閉じる（closed）', () => {
  it('変更が無ければ、確かめずに閉じる', async () => {
    const o = openAt(TWO_TABLES, 2);
    await o.service.closed(o.id);
    expect(o.f.notifier.confirms).toBe(0);
    expect(o.service.isOpen(DOC, 2)).toBe(false);
    expect(o.f.view.viewsChanged).toBe(2);
  });

  it('変更があって「破棄」なら、書き戻さずに閉じる', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    o.f.notifier.answer = 'discard';
    await o.service.closed(o.id);
    expect(o.f.notifier.confirms).toBe(1);
    expect(o.f.document.replaced).toHaveLength(0);
    expect(o.f.view.opened).toHaveLength(1);
  });

  it('「書き戻す」なら書き戻して閉じる（ビューが閉じたあとにトーストを頼む）', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    o.f.notifier.answer = 'writeBack';
    await o.service.closed(o.id);
    expect(o.f.document.texts.get(DOC)).toContain('| x | 2 |');
    expect(o.f.view.opened).toHaveLength(1);
    expect(o.service.isOpen(DOC, 2)).toBe(false);
  });

  it('「ビューに戻る」なら、編集セッションを保ったまま作り直す', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    o.f.notifier.answer = 'return';
    await o.service.closed(o.id);
    expect(o.f.view.opened).toHaveLength(2);
    expect(o.f.view.opened[1]!.view).toBe(o.id);
    expect(o.f.view.opened[1]!.table.rows[1]).toEqual(['x', '2']);
    expect(o.service.isOpen(DOC, 2)).toBe(true);
    expect(o.view().disposed).toBe(false);
  });

  it('「書き戻す」で書き戻せなかったら、作り直す', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setCell(o.id, { row: 1, column: 0 }, 'x');
    o.f.notifier.answer = 'writeBack';
    o.f.document.replaceFails = true;
    await o.service.closed(o.id);
    expect(o.f.view.opened).toHaveLength(2);
  });

  it('編集中に閉じたら、編集中を下ろす', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setEditing(o.id, true);
    await o.service.closed(o.id);
    expect(o.f.view.editing).toEqual([true, false]);
    expect(o.f.diagnostics.published.size).toBe(0);
  });
});

describe('パレットからの操作と、編集中', () => {
  it('編集中は、パレットからの操作・コピー・貼り付けを止めて理由を伝える', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.setEditing(o.id, true);
    o.service.applyCommandFromPalette(o.id, 'insertRowBelow');
    o.service.copyFromPalette(o.id);
    await o.service.pasteFromPalette(o.id);
    expect(o.view().session.table.rowCount).toBe(2);
    expect(o.f.notifier.statuses).toEqual([
      'セルの編集中は実行できません（Enter で確定してから）',
      'セルの編集中は実行できません（Enter で確定してから）',
      'セルの編集中は実行できません（Enter で確定してから）',
    ]);
  });

  it('編集中でなければ、パレットからの操作と貼り付けを適用する', async () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.applyCommandFromPalette(o.id, 'insertRowBelow');
    expect(o.view().session.table.rowCount).toBe(3);
    o.f.clipboard.text = 'p';
    await o.service.pasteFromPalette(o.id);
    expect(o.view().session.table.cellAt(o.view().session.cursor)).toBe('p');
  });

  it('非アクティブになったら、編集中なら確定させる（編集中でなければ何もしない）', () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.deactivated(o.id);
    expect(o.f.view.endEdits).toEqual([]);
    o.service.setEditing(o.id, true);
    o.service.deactivated(o.id);
    expect(o.view().editing).toBe(false);
    expect(o.f.view.editing).toEqual([true, false]);
    expect(o.f.view.endEdits).toEqual([o.id]);
  });
});

describe('クリップボードへのコピー（copy）', () => {
  it('列の範囲が無ければ、現在のセルの値を書く', () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.moveCursor(o.id, { row: 1, column: 1 }, null);
    o.service.copy(o.id);
    expect(o.f.clipboard.text).toBe('2');
    expect(o.f.notifier.statuses).toEqual(['セルの値をコピーしました']);
  });

  it('列の範囲があれば、範囲の列の全行を TSV で書く', () => {
    const o = openAt(TWO_TABLES, 2);
    o.service.moveCursor(o.id, { row: 1, column: 0 }, [0, 1]);
    o.service.copy(o.id);
    expect(o.f.clipboard.text).toBe('a\tb\r\n1\t2');
    expect(o.f.notifier.statuses).toEqual(['2 列をコピーしました（Excel へ貼り付けられます）']);
  });
});

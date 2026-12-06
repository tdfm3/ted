import { describe, expect, it } from 'vitest';
import { EditSession, UNDO_LIMIT, type CommandResult, type PasteResult } from '../../src/editing/editSession';
import type { ColumnBuffer } from '../../src/editing/columnBuffer';
import type { Rejection, RejectionCode } from '../../src/editing/rejection';
import { TABLE_COMMANDS } from '../../src/editing/tableCommand';
import type { ColumnData } from '../../src/table/columnData';
import { Table } from '../../src/table/table';

// 編集セッション（集約）の規則：操作の対象、操作後のカーソル、取り消しの履歴、列の範囲、列バッファ、拒否の理由。
// editor の sessionOps.test.ts と colops.test.ts から、規則を確かめているものを読み替えて移した（対応は tasklist.md）。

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

/** table() を開き、カーソルと列の範囲を移した編集セッション */
function at(row: number, column: number, columns: readonly number[] | null = null, base: Table = table()): EditSession {
  return EditSession.open(base).moveCursor({ row, column }, columns);
}

const NO_BUFFER: ColumnBuffer = [];

function applied(result: CommandResult): { session: EditSession; buffer: ColumnBuffer } {
  if (result.kind !== 'applied') throw new Error(`rejected: ${result.reason}`);
  return result;
}

function pasted(result: PasteResult): EditSession {
  if (result.kind !== 'applied') throw new Error(`rejected: ${result.reason}`);
  return result.session;
}

function rejected(result: CommandResult | PasteResult): Rejection {
  if (result.kind !== 'rejected') throw new Error('applied');
  return result;
}

/** 指定した回数だけ取り消せて、それ以上は取り消せない */
function undoDepth(session: EditSession): number {
  let s = session;
  let n = 0;
  while (s.canUndo) {
    s = s.undo();
    n++;
  }
  return n;
}

describe('操作の名前（TABLE_COMMANDS）', () => {
  it('12 種で、重複が無い', () => {
    expect(TABLE_COMMANDS.length).toBe(12);
    expect(new Set(TABLE_COMMANDS).size).toBe(12);
  });
});

describe('表を開く（open）', () => {
  it('カーソルは左上、列の範囲は無し、基準の表は開いた表、履歴は空', () => {
    const t = table();
    const s = EditSession.open(t);
    expect(s.table).toBe(t);
    expect(s.baseline).toBe(t);
    expect(s.cursor).toEqual({ row: 0, column: 0 });
    expect(s.selection).toBeNull();
    expect(s.canUndo).toBe(false);
    expect(s.canRedo).toBe(false);
    expect(s.isDirty).toBe(false);
  });
});

describe('列の追加（insertColumnRight / insertColumnLeft）', () => {
  it('insertColumnRight は現在の列の右に空の列を入れ、追加した列へ移る', () => {
    const { session } = applied(at(1, 1).apply('insertColumnRight', NO_BUFFER));
    expect(session.table.rows[1]).toEqual(['a1', 'a2', '', 'a3']);
    expect(session.table.alignments).toEqual(['left', 'center', 'none', 'none']);
    expect(session.cursor).toEqual({ row: 1, column: 2 });
  });

  it('insertColumnLeft は現在の列の左に空の列を入れ、追加した列へ移る', () => {
    const { session } = applied(at(1, 1).apply('insertColumnLeft', NO_BUFFER));
    expect(session.table.rows[1]).toEqual(['a1', '', 'a2', 'a3']);
    expect(session.cursor).toEqual({ row: 1, column: 1 });
  });

  it('最後の列で insertColumnRight を押すと、右端に足される', () => {
    const { session } = applied(at(0, 2).apply('insertColumnRight', NO_BUFFER));
    expect(session.table.rows[0]).toEqual(['h1', 'h2', 'h3', '']);
    expect(session.cursor).toEqual({ row: 0, column: 3 });
  });

  it('先頭の列で insertColumnLeft を押すと、先頭に足される', () => {
    const { session } = applied(at(1, 0).apply('insertColumnLeft', NO_BUFFER));
    expect(session.table.rows[1]).toEqual(['', 'a1', 'a2', 'a3']);
    expect(session.cursor).toEqual({ row: 1, column: 0 });
  });
});

describe('列のコピー（copyColumns）', () => {
  it('列の範囲が無いときは、現在の列を配置ごと列バッファに入れ、編集セッションは変えない', () => {
    const s = at(1, 1);
    const result = applied(s.apply('copyColumns', NO_BUFFER));
    expect(result.buffer).toEqual([{ cells: ['h2', 'a2', 'b2'], alignment: 'center' }]);
    expect(result.session).toBe(s);
    expect(result.session.canUndo).toBe(false);
  });

  it('列の範囲があるときは、範囲の列を左から順に入れる', () => {
    const { buffer } = applied(at(1, 1, [2, 0]).apply('copyColumns', NO_BUFFER));
    expect(buffer.map((c) => c.cells[0])).toEqual(['h1', 'h3']);
  });
});

describe('列の貼り付け（pasteColumns）', () => {
  const col: ColumnData = { cells: ['x0', 'x1', 'x2'], alignment: 'right' };

  it('現在の列の左に貼り付け、貼り付けた先頭の列へ移る。列バッファは受け取ったまま返す', () => {
    const buffer: ColumnBuffer = [col];
    const result = applied(at(1, 1).apply('pasteColumns', buffer));
    expect(result.session.table.rows[1]).toEqual(['a1', 'x1', 'a2', 'a3']);
    expect(result.session.table.alignments).toEqual(['left', 'right', 'center', 'none']);
    expect(result.session.cursor).toEqual({ row: 1, column: 1 });
    expect(result.buffer).toBe(buffer);
  });

  it('最後の列では、最後の列の左に貼り付ける', () => {
    const { session } = applied(at(1, 2).apply('pasteColumns', [col]));
    expect(session.table.rows[1]).toEqual(['a1', 'a2', 'x1', 'a3']);
    expect(session.cursor).toEqual({ row: 1, column: 2 });
  });

  it('列バッファが空のときは columnBufferEmpty で拒否する', () => {
    expect(rejected(at(1, 1).apply('pasteColumns', NO_BUFFER)).reason).toBe('columnBufferEmpty');
  });

  it('列バッファが空なら、列の範囲があっても columnBufferEmpty を先に返す', () => {
    expect(rejected(at(1, 1, [1]).apply('pasteColumns', NO_BUFFER)).reason).toBe('columnBufferEmpty');
  });

  it('列の範囲が空の配列のときは、範囲が無いものとして貼り付ける', () => {
    const s = at(1, 1, []);
    expect(s.selection).toBeNull();
    const { session } = applied(s.apply('pasteColumns', [col]));
    expect(session.table.rows[1]).toEqual(['a1', 'x1', 'a2', 'a3']);
  });

  it('列の範囲があるときは columnSelectionActive で拒否する', () => {
    expect(rejected(at(1, 1, [1]).apply('pasteColumns', [col])).reason).toBe('columnSelectionActive');
  });

  it('行数が違う列は rowCountMismatch で拒否する', () => {
    const short: ColumnData = { cells: ['y0', 'y1'], alignment: 'none' };
    const r = rejected(at(1, 1).apply('pasteColumns', [short]));
    expect(r.reason).toBe('rowCountMismatch');
    expect(r.params).toEqual({ sourceRows: 2, tableRows: 3 });
  });
});

describe('列の切り取り（cutColumns）', () => {
  it('現在の列を消して新しい列バッファで返し、カーソルはその位置のまま', () => {
    const { session, buffer } = applied(at(1, 1).apply('cutColumns', NO_BUFFER));
    expect(session.table.rows[1]).toEqual(['a1', 'a3']);
    expect(buffer).toEqual([{ cells: ['h2', 'a2', 'b2'], alignment: 'center' }]);
    expect(session.cursor).toEqual({ row: 1, column: 1 });
  });

  it('列の範囲があるときは範囲を消し、カーソルは消えた列のうち左端の位置へ（表の中に収める）', () => {
    const { session, buffer } = applied(at(2, 0, [1, 2]).apply('cutColumns', NO_BUFFER));
    expect(session.table.rows[2]).toEqual(['b1']);
    expect(buffer.length).toBe(2);
    expect(session.cursor).toEqual({ row: 2, column: 0 });
  });

  it('範囲の左端が現在の列より左にあるときは、カーソルは範囲の左端の位置へ移る', () => {
    const { session } = applied(at(1, 2, [0]).apply('cutColumns', NO_BUFFER));
    expect(session.table.rows[1]).toEqual(['a2', 'a3']);
    expect(session.cursor).toEqual({ row: 1, column: 0 });
  });

  it('最後の 1 列は lastColumnNotDeletable で拒否し、列バッファを返さない', () => {
    const s = at(1, 0, null, Table.create([['h'], ['v']], ['none']));
    const r = s.apply('cutColumns', [{ cells: ['k0', 'k1'], alignment: 'left' }]);
    expect(r).toEqual({ kind: 'rejected', reason: 'lastColumnNotDeletable', params: {} });
  });

  it('範囲がすべての列のときも lastColumnNotDeletable で拒否する', () => {
    expect(rejected(at(1, 1, [0, 1, 2]).apply('cutColumns', NO_BUFFER)).reason).toBe('lastColumnNotDeletable');
  });
});

describe('行の挿入（insertRowAbove / insertRowBelow）', () => {
  it('insertRowAbove は現在の行の上に入り、挿入した行へ移る', () => {
    const { session } = applied(at(2, 1).apply('insertRowAbove', NO_BUFFER));
    expect(session.table.rows.map((r) => r[0])).toEqual(['h1', 'a1', '', 'b1']);
    expect(session.cursor).toEqual({ row: 2, column: 1 });
  });

  it('見出し行で insertRowAbove を押すと、拒否せず 2 行目に入る', () => {
    const { session } = applied(at(0, 2).apply('insertRowAbove', NO_BUFFER));
    expect(session.table.rows.map((r) => r[0])).toEqual(['h1', '', 'a1', 'b1']);
    expect(session.cursor).toEqual({ row: 1, column: 2 });
  });

  it('insertRowBelow は現在の行の下に入り、挿入した行へ移る', () => {
    const { session } = applied(at(2, 0).apply('insertRowBelow', NO_BUFFER));
    expect(session.table.rows.map((r) => r[0])).toEqual(['h1', 'a1', 'b1', '']);
    expect(session.cursor).toEqual({ row: 3, column: 0 });
  });
});

describe('行の削除（deleteRow）', () => {
  it('現在の行を消し、カーソルは同じ位置のまま', () => {
    const { session } = applied(at(1, 2).apply('deleteRow', NO_BUFFER));
    expect(session.table.rows.map((r) => r[0])).toEqual(['h1', 'b1']);
    expect(session.cursor).toEqual({ row: 1, column: 2 });
  });

  it('最後の行を消すと、カーソルは表の中に収まる', () => {
    const { session } = applied(at(2, 1).apply('deleteRow', NO_BUFFER));
    expect(session.cursor).toEqual({ row: 1, column: 1 });
  });

  it('見出し行は headerRowNotDeletable で拒否する', () => {
    expect(rejected(at(0, 0).apply('deleteRow', NO_BUFFER)).reason).toBe('headerRowNotDeletable');
  });
});

describe('配置（alignLeft / alignCenter / alignRight）', () => {
  it('押したキーの配置にし、カーソルは動かない', () => {
    const { session } = applied(at(2, 2).apply('alignRight', NO_BUFFER));
    expect(session.table.alignments).toEqual(['left', 'center', 'right']);
    expect(session.cursor).toEqual({ row: 2, column: 2 });
  });

  it('対象の列がすでに押したキーの配置なら、既定に戻す', () => {
    const { session } = applied(at(1, 1).apply('alignCenter', NO_BUFFER));
    expect(session.table.alignments).toEqual(['left', 'none', 'none']);
  });

  it('範囲の列の配置が 1 列でも違えば、押したキーの配置にそろえる', () => {
    const { session } = applied(at(1, 1, [0, 1]).apply('alignLeft', NO_BUFFER));
    expect(session.table.alignments).toEqual(['left', 'left', 'none']);
  });

  it('範囲の列がすべて押したキーの配置なら、すべて既定に戻す', () => {
    const base = Table.create(table().rows, ['left', 'left', 'none']);
    const { session } = applied(at(1, 1, [0, 1], base).apply('alignLeft', NO_BUFFER));
    expect(session.table.alignments).toEqual(['none', 'none', 'none']);
  });

  it('2 回押すと、既定 → 配置 → 既定 と往復する', () => {
    const first = applied(at(1, 2).apply('alignLeft', NO_BUFFER)).session;
    expect(first.table.alignments[2]).toBe('left');
    const second = applied(first.apply('alignLeft', NO_BUFFER)).session;
    expect(second.table.alignments[2]).toBe('none');
  });
});

describe('列を空にする（clearColumns）', () => {
  it('現在の列の全セル（見出し行を含む）を空にし、配置は残し、カーソルは動かない', () => {
    const { session } = applied(at(1, 1).apply('clearColumns', NO_BUFFER));
    expect(session.table.rows.map((r) => r[1])).toEqual(['', '', '']);
    expect(session.table.alignments).toEqual(['left', 'center', 'none']);
    expect(session.cursor).toEqual({ row: 1, column: 1 });
  });

  it('列の範囲があるときは、範囲の列をすべて空にする', () => {
    const { session } = applied(at(1, 1, [0, 1, 2]).apply('clearColumns', NO_BUFFER));
    expect(session.table.rows.every((row) => row.every((v) => v === ''))).toBe(true);
  });
});

describe('拒否されたとき', () => {
  /** 取り消しとやり直しの履歴を 1 件ずつ持ち（表は 4 行）、カーソルと列の範囲を移した編集セッション */
  function prepared(row: number, column: number, columns: readonly number[] | null): EditSession {
    const twice = applied(applied(at(1, 1).apply('insertRowBelow', NO_BUFFER)).session.apply('insertRowBelow', NO_BUFFER));
    return twice.session.undo().moveCursor({ row, column }, columns);
  }

  function snapshot(s: EditSession): unknown {
    return {
      table: s.table,
      baseline: s.baseline,
      cursor: s.cursor,
      selection: s.selection?.columns,
      canUndo: s.canUndo,
      canRedo: s.canRedo,
    };
  }

  const cases: readonly {
    readonly name: string;
    readonly session: () => EditSession;
    readonly run: (s: EditSession) => CommandResult | PasteResult;
    readonly reason: RejectionCode;
  }[] = [
    {
      name: '見出し行の削除',
      session: () => prepared(0, 1, null),
      run: (s) => s.apply('deleteRow', NO_BUFFER),
      reason: 'headerRowNotDeletable',
    },
    {
      name: '最後の列の切り取り',
      session: () => prepared(1, 1, [0, 1, 2]),
      run: (s) => s.apply('cutColumns', NO_BUFFER),
      reason: 'lastColumnNotDeletable',
    },
    {
      name: '行数が違う列の貼り付け',
      session: () => prepared(1, 1, null),
      run: (s) => s.apply('pasteColumns', [{ cells: ['y'], alignment: 'none' }]),
      reason: 'rowCountMismatch',
    },
    {
      name: '上限を超える貼り付け',
      session: () => prepared(1, 1, [0]),
      run: (s) => s.paste({ row: 0, column: 0 }, [new Array<string>(101).fill('x')]),
      reason: 'pasteTooLarge',
    },
    {
      name: '列の範囲があるときの列の貼り付け',
      session: () => prepared(1, 1, [0]),
      run: (s) => s.apply('pasteColumns', [{ cells: ['x0', 'x1', 'x2', 'x3'], alignment: 'none' }]),
      reason: 'columnSelectionActive',
    },
    {
      name: '列バッファが空のときの列の貼り付け',
      session: () => prepared(1, 1, [0]),
      run: (s) => s.apply('pasteColumns', NO_BUFFER),
      reason: 'columnBufferEmpty',
    },
  ];

  for (const c of cases) {
    it(`${c.name}は ${c.reason} で拒否し、表、基準の表、カーソル、列の範囲、履歴を変えない`, () => {
      const s = c.session();
      expect(s.canUndo && s.canRedo).toBe(true);
      const before = snapshot(s);
      expect(rejected(c.run(s)).reason).toBe(c.reason);
      expect(snapshot(s)).toEqual(before);
    });
  }

  // ドメインは本物のまま、渡す値の側で想定していない例外を起こす
  it('TableError でない例外は、結果にせず投げ直す（paste）', () => {
    const badRow = new Proxy([] as string[], {
      get: () => {
        throw new RangeError('unexpected');
      },
    });
    expect(() => at(1, 1).paste({ row: 1, column: 1 }, [badRow])).toThrow(RangeError);
  });

  it('TableError でない例外は、結果にせず投げ直す（apply）', () => {
    const badColumn = new Proxy({ cells: [], alignment: 'none' } as ColumnData, {
      get: () => {
        throw new RangeError('unexpected');
      },
    });
    expect(() => at(1, 1).apply('pasteColumns', [badColumn])).toThrow(RangeError);
  });
});

describe('取り消しの履歴', () => {
  it('表が変わると、前の表とカーソルを履歴に積み、やり直しの履歴を消す', () => {
    const changed = applied(at(1, 1).apply('insertRowBelow', NO_BUFFER)).session;
    const undone = changed.undo();
    expect(undone.canRedo).toBe(true);
    const next = applied(undone.apply('insertColumnRight', NO_BUFFER)).session;
    expect(next.canRedo).toBe(false);
    const back = next.undo();
    expect(back.table.equals(table())).toBe(true);
    expect(back.cursor).toEqual({ row: 1, column: 1 });
  });

  it('表が変わらないときは積まず、カーソルだけを表の中に収める', () => {
    const s = pasted(at(1, 1).paste({ row: 9, column: 9 }, []));
    expect(s.canUndo).toBe(false);
    expect(s.cursor).toEqual({ row: 2, column: 2 });
  });

  it('表が変わらない操作は、履歴に積まない', () => {
    // 1 回目で列 B が空になる。2 回目は表が変わらない
    const once = applied(at(1, 1).apply('clearColumns', NO_BUFFER)).session;
    const twice = applied(once.apply('clearColumns', NO_BUFFER)).session;
    expect(undoDepth(twice)).toBe(1);
  });

  it(`履歴は ${UNDO_LIMIT} 件までで、超えたら最も古いものを捨てる`, () => {
    expect(UNDO_LIMIT).toBe(200);
    let s = EditSession.open(Table.create([['0']], ['none']));
    for (let i = 1; i <= UNDO_LIMIT + 1; i++) {
      s = s.setCell({ row: 0, column: 0 }, String(i));
    }
    let n = 0;
    while (s.canUndo) {
      s = s.undo();
      n++;
    }
    expect(n).toBe(UNDO_LIMIT);
    expect(s.table.rows[0]?.[0]).toBe('1');
  });
});

describe('取り消しとやり直し（undo / redo）', () => {
  it('取り消すと前の表とカーソルに戻り、やり直すと操作後に戻る', () => {
    const after = applied(at(2, 0).apply('insertRowBelow', NO_BUFFER)).session;
    const undone = after.undo();
    expect(undone.table.equals(table())).toBe(true);
    expect(undone.cursor).toEqual({ row: 2, column: 0 });
    expect(undone.canUndo).toBe(false);
    expect(undone.canRedo).toBe(true);

    const redone = undone.redo();
    expect(redone.table.equals(after.table)).toBe(true);
    expect(redone.cursor).toEqual(after.cursor);
    expect(redone.canUndo).toBe(true);
    expect(redone.canRedo).toBe(false);
  });

  it('取り消しの履歴が空なら、自分を返す', () => {
    const s = at(1, 1);
    expect(s.undo()).toBe(s);
  });

  it('やり直しの履歴が空なら、自分を返す', () => {
    const s = at(1, 1);
    expect(s.redo()).toBe(s);
  });

  it('最後の行を消したあとに取り消すと、消す前のカーソルに戻る', () => {
    const deleted = applied(at(2, 1).apply('deleteRow', NO_BUFFER)).session;
    expect(deleted.cursor).toEqual({ row: 1, column: 1 });
    expect(deleted.undo().cursor).toEqual({ row: 2, column: 1 });
    expect(deleted.undo().redo().cursor).toEqual({ row: 1, column: 1 });
  });
});

describe('列の範囲の解除', () => {
  it('列の数が変わる操作のあとは、列の範囲を解除する', () => {
    const { session } = applied(at(1, 1, [0, 1]).apply('cutColumns', NO_BUFFER));
    expect(session.selection).toBeNull();
  });

  it('列の数が変わらない操作のあとは、列の範囲を残す', () => {
    const { session } = applied(at(1, 1, [0, 1]).apply('insertRowBelow', NO_BUFFER));
    expect(session.selection?.columns).toEqual([0, 1]);
  });

  it('取り消しで列の数が変わるときも、列の範囲を解除する', () => {
    const inserted = applied(at(1, 1).apply('insertColumnRight', NO_BUFFER)).session.moveCursor({ row: 1, column: 1 }, [0]);
    expect(inserted.undo().selection).toBeNull();
  });

  it('貼り付けで列の数が変われば、列の範囲を解除する', () => {
    const s = pasted(at(0, 2, [0]).paste({ row: 0, column: 2 }, [['x', 'y']]));
    expect(s.table.columnCount).toBe(4);
    expect(s.selection).toBeNull();
  });
});

describe('カーソルと列の範囲を移す（moveCursor）', () => {
  it('表の外のカーソルは、表の中に収める', () => {
    expect(at(1, 1).moveCursor({ row: 3, column: 9 }, null).cursor).toEqual({ row: 2, column: 2 });
  });

  it('列の範囲は、表の中の列だけを残す', () => {
    expect(at(1, 1).moveCursor({ row: 1, column: 1 }, [5, 2, -1, 0]).selection?.columns).toEqual([0, 2]);
  });

  it('表の中の列が 1 つも残らなければ、列の範囲を解除する', () => {
    expect(at(1, 1, [1]).moveCursor({ row: 1, column: 1 }, [5]).selection).toBeNull();
  });

  it('null を渡すと、列の範囲を解除する', () => {
    expect(at(1, 1, [1]).moveCursor({ row: 1, column: 1 }, null).selection).toBeNull();
  });

  it('表と履歴は変えない', () => {
    const changed = applied(at(1, 1).apply('insertRowBelow', NO_BUFFER)).session;
    const moved = changed.moveCursor({ row: 0, column: 0 }, [1]);
    expect(moved.table).toBe(changed.table);
    expect(moved.canUndo).toBe(true);
  });
});

describe('セルの値（setCell）', () => {
  it('値を正規化して入れ、履歴に積み、カーソルは動かさない', () => {
    const s = at(2, 2).setCell({ row: 1, column: 0 }, '  新しい値\r\n2 行目  ');
    expect(s.table.rows[1]?.[0]).toBe('新しい値\n2 行目');
    expect(s.canUndo).toBe(true);
    expect(s.cursor).toEqual({ row: 2, column: 2 });
  });

  it('値が同じなら、履歴に積まない', () => {
    expect(at(1, 1).setCell({ row: 1, column: 0 }, 'a1').canUndo).toBe(false);
  });
});

describe('貼り付け（paste）', () => {
  it('位置を左上として上書きし、カーソルをその位置にする', () => {
    const s = pasted(at(2, 2).paste({ row: 1, column: 0 }, [['p', 'q'], ['r', 's']]));
    expect(s.table.rows).toEqual([
      ['h1', 'h2', 'h3'],
      ['p', 'q', 'a3'],
      ['r', 's', 'b3'],
    ]);
    expect(s.cursor).toEqual({ row: 1, column: 0 });
    expect(s.canUndo).toBe(true);
  });

  it('はみ出す分の行と列を足す（新しい列の配置は既定）', () => {
    const s = pasted(at(2, 2).paste({ row: 2, column: 2 }, [['p', 'q'], ['r', 's']]));
    expect(s.table.rows.length).toBe(4);
    expect(s.table.alignments).toEqual(['left', 'center', 'none', 'none']);
    expect(s.table.rows[3]).toEqual(['', '', 'r', 's']);
  });

  it('上限を超えるときは pasteTooLarge で拒否する', () => {
    const r = rejected(at(0, 0).paste({ row: 0, column: 0 }, [new Array<string>(101).fill('x')]));
    expect(r.reason).toBe('pasteTooLarge');
    expect(r.params).toEqual({ maxRows: 1000, maxColumns: 100 });
  });
});

describe('書き戻していない変更（isDirty / markSaved）', () => {
  it('表が変わると isDirty、markSaved で基準の表がいまの表になる', () => {
    const changed = at(1, 1).setCell({ row: 1, column: 0 }, 'z');
    expect(changed.isDirty).toBe(true);
    const saved = changed.markSaved();
    expect(saved.isDirty).toBe(false);
    expect(saved.baseline).toBe(changed.table);
    expect(saved.canUndo).toBe(true);
  });

  it('取り消して基準の表と同じ内容に戻れば、isDirty ではない', () => {
    const changed = at(1, 1).setCell({ row: 1, column: 0 }, 'z');
    expect(changed.undo().isDirty).toBe(false);
  });
});

describe('列バッファ', () => {
  it('渡した列バッファは変わらない', () => {
    const col: ColumnData = { cells: ['x0', 'x1', 'x2'], alignment: 'right' };
    const buffer: ColumnBuffer = [col];
    for (const command of TABLE_COMMANDS) {
      at(1, 1).apply(command, buffer);
    }
    expect(buffer).toEqual([col]);
    expect(buffer.length).toBe(1);
  });

  it('列のコピーと切り取り以外は、受け取った列バッファをそのまま返す', () => {
    const buffer: ColumnBuffer = [{ cells: ['x0', 'x1', 'x2'], alignment: 'right' }];
    for (const command of TABLE_COMMANDS) {
      if (command === 'copyColumns' || command === 'cutColumns') continue;
      const result = at(1, 1).apply(command, buffer);
      if (result.kind === 'applied') expect(result.buffer, command).toBe(buffer);
    }
  });
});

describe('型で守る不変条件', () => {
  it('欄は書き換えられず、履歴とコンストラクタは外から使えない', () => {
    const s = EditSession.open(table());
    const check = (): void => {
      // @ts-expect-error table は読み取り専用
      s.table = table();
      // @ts-expect-error cursor は読み取り専用
      s.cursor = { row: 0, column: 0 };
      // @ts-expect-error selection は読み取り専用
      s.selection = null;
      // @ts-expect-error baseline は読み取り専用
      s.baseline = table();
      // @ts-expect-error 取り消しの履歴は外から見えない
      void s.past;
      // @ts-expect-error やり直しの履歴は外から見えない
      void s.future;
      // @ts-expect-error コンストラクタは private
      void new EditSession(table(), table(), { row: 0, column: 0 }, null, [], []);
    };
    expect(typeof check).toBe('function');
  });
});

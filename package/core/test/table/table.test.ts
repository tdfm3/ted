import { describe, expect, it } from 'vitest';
import type { Alignment } from '../../src/table/alignment';
import type { ColumnData } from '../../src/table/columnData';
import { ColumnSelection } from '../../src/table/columnSelection';
import { PASTE_MAX_COLS, PASTE_MAX_ROWS, Table } from '../../src/table/table';
import { TableError, type TableErrorCode, type TableErrorParams } from '../../src/table/tableError';

/** fn が、コード code（と params）の TableError を投げることを確かめる */
function expectTableError(fn: () => unknown, code: TableErrorCode, params: TableErrorParams = {}): void {
  let caught: unknown = undefined;
  try {
    fn();
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(TableError);
  expect((caught as TableError).code).toBe(code);
  expect((caught as TableError).params).toEqual(params);
}

function table(rows: string[][], alignments: Alignment[]): Table {
  return Table.create(rows, alignments);
}

function base(): Table {
  return table(
    [
      ['h1', 'h2', 'h3'],
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ],
    ['none', 'center', 'right']
  );
}

/** 列の範囲 */
function cols(...columns: number[]): ColumnSelection {
  return ColumnSelection.of(columns);
}

describe('Table.create（形の不変条件）', () => {
  it('行と列の数がそろった表を作り、行数と列数を返す', () => {
    const t = base();
    expect(t.rowCount).toBe(3);
    expect(t.columnCount).toBe(3);
  });

  it('行が 0 なら invalidTable', () => {
    expectTableError(() => Table.create([], ['none']), 'invalidTable');
  });

  it('列が 0 なら invalidTable', () => {
    expectTableError(() => Table.create([[]], []), 'invalidTable');
  });

  it('行ごとに列の数が違えば invalidTable', () => {
    expectTableError(() => Table.create([['a', 'b'], ['c']], ['none', 'none']), 'invalidTable');
  });

  it('配置の数が列の数と違えば invalidTable', () => {
    expectTableError(() => Table.create([['a', 'b']], ['none']), 'invalidTable');
    expectTableError(() => Table.create([['a']], ['none', 'left']), 'invalidTable');
  });

  it('正規化されていないセルの値（末尾の改行・先頭の全角の空白・単独の CR）も、直さずに受け付ける', () => {
    const t = table([['a\n', '\u3000b', 'x\ry']], ['none', 'none', 'none']);
    expect(t.rows[0]).toEqual(['a\n', '\u3000b', 'x\ry']);
  });

  it('渡した配列を複製して持つ（あとで元の配列を書き換えても、表は変わらない）', () => {
    const rows = [['a']];
    const alignments: Alignment[] = ['none'];
    const t = Table.create(rows, alignments);
    rows[0]![0] = 'x';
    alignments[0] = 'left';
    expect(t.rows[0]![0]).toBe('a');
    expect(t.alignments[0]).toBe('none');
  });

  it('行の並びと配置は、型の上で書き換えられない', () => {
    const t = base();
    // @ts-expect-error rows は読み取り専用
    t.rows[0]![0] = 'x';
    // @ts-expect-error alignments は読み取り専用
    t.alignments[0] = 'left';
    // @ts-expect-error rows そのものも差し替えられない
    t.rows = [];
    expect(t).toBeInstanceOf(Table);
  });
});

describe('Table.empty（新しい表の初期値）', () => {
  it('空の 1 セル（列 A・行 1）だけを持つ', () => {
    const t = Table.empty();
    expect(t.rows).toEqual([['']]);
    expect(t.alignments).toEqual(['none']);
    expect(t.rowCount).toBe(1);
    expect(t.columnCount).toBe(1);
  });

  it('呼ぶたびに別のオブジェクトを返す（共有しない）', () => {
    const a = Table.empty();
    const b = Table.empty();
    expect(a).not.toBe(b);
    expect(a.rows).not.toBe(b.rows);
    expect(a.rows[0]).not.toBe(b.rows[0]);
  });
});

describe('equals（書き戻していない変更があるかの判定）', () => {
  const t = table([['a', 'b'], ['c', 'd']], ['none', 'center']);

  it('同じ内容なら true（別オブジェクトでも）', () => {
    expect(t.equals(table([['a', 'b'], ['c', 'd']], ['none', 'center']))).toBe(true);
  });

  it('セル・行数・列数・配置の違いを検出する', () => {
    expect(t.equals(table([['a', 'X'], ['c', 'd']], ['none', 'center']))).toBe(false);
    expect(t.equals(table([['a', 'b']], ['none', 'center']))).toBe(false);
    expect(t.equals(table([['a'], ['c']], ['none']))).toBe(false);
    expect(t.equals(table([['a', 'b'], ['c', 'd']], ['none', 'right']))).toBe(false);
  });
});

describe('cellAt（範囲外は空文字）', () => {
  it('範囲内は値・範囲外は空文字', () => {
    const t = table([['a', 'b']], ['none', 'none']);
    expect(t.cellAt({ row: 0, column: 1 })).toBe('b');
    expect(t.cellAt({ row: 5, column: 0 })).toBe('');
    expect(t.cellAt({ row: 0, column: 9 })).toBe('');
  });
});

describe('setCell', () => {
  it('指定セルだけを書き換える', () => {
    const next = base().setCell({ row: 1, column: 1 }, 'X');
    expect(next.rows[1]).toEqual(['a', 'X', 'c']);
    expect(next.rows[0]).toEqual(['h1', 'h2', 'h3']);
  });

  it('値は正規化される（前後の空白・CRLF）', () => {
    expect(base().setCell({ row: 0, column: 0 }, '  x\r\ny  ').rows[0]![0]).toBe('x\ny');
  });

  it('範囲外の位置は表の中へ丸められる', () => {
    expect(base().setCell({ row: 99, column: 99 }, 'Z').rows[2]![2]).toBe('Z');
  });

  it('元の表を変更しない', () => {
    const t = base();
    t.setCell({ row: 1, column: 1 }, 'X');
    expect(t.rows[1]).toEqual(['a', 'b', 'c']);
  });
});

describe('insertRow', () => {
  it('指定位置に空行を差し込む', () => {
    const next = base().insertRow(1);
    expect(next.rows.length).toBe(4);
    expect(next.rows[1]).toEqual(['', '', '']);
    expect(next.rows[2]).toEqual(['a', 'b', 'c']);
  });

  it('見出し行の上には入らない（0 は 1 として扱う）', () => {
    expect(base().insertRow(0).rows[0]).toEqual(['h1', 'h2', 'h3']);
    expect(base().insertRow(0).rows[1]).toEqual(['', '', '']);
  });

  it('行数と同じ位置なら末尾へ追加する', () => {
    const next = base().insertRow(3);
    expect(next.rows.length).toBe(4);
    expect(next.rows[3]).toEqual(['', '', '']);
  });

  it('配置は変わらず、元の表も変わらない', () => {
    const t = base();
    const next = t.insertRow(1);
    expect(next.alignments).toEqual(['none', 'center', 'right']);
    expect(t.rows.length).toBe(3);
  });
});

describe('insertEmptyColumn', () => {
  it('指定位置に空列を差し込む（配置は none）', () => {
    const next = base().insertEmptyColumn(1);
    expect(next.alignments).toEqual(['none', 'none', 'center', 'right']);
    expect(next.rows[0]).toEqual(['h1', '', 'h2', 'h3']);
    expect(next.rows[2]).toEqual(['d', '', 'e', 'f']);
  });

  it('左端（0）と右端（列数）にも入る', () => {
    expect(base().insertEmptyColumn(0).rows[0]).toEqual(['', 'h1', 'h2', 'h3']);
    expect(base().insertEmptyColumn(3).rows[0]).toEqual(['h1', 'h2', 'h3', '']);
  });

  it('元の表を変更しない', () => {
    const t = base();
    t.insertEmptyColumn(0);
    expect(t.alignments.length).toBe(3);
    expect(t.rows[0]!.length).toBe(3);
  });
});

describe('deleteRow', () => {
  it('本体行を削除する', () => {
    const next = base().deleteRow(1);
    expect(next.rows).toEqual([['h1', 'h2', 'h3'], ['d', 'e', 'f']]);
  });

  it('見出し行は削除できない', () => {
    expectTableError(() => base().deleteRow(0), 'headerRowNotDeletable');
  });

  it('無い行は削除できない', () => {
    expectTableError(() => base().deleteRow(3), 'noSuchRow');
  });

  it('見出し行だけの表でも拒否する', () => {
    expectTableError(() => table([['a']], ['none']).deleteRow(0), 'headerRowNotDeletable');
  });
});

describe('deleteColumns（1 列）', () => {
  it('列と配置を同時に削除する', () => {
    const next = base().deleteColumns(cols(1));
    expect(next.alignments).toEqual(['none', 'right']);
    expect(next.rows[0]).toEqual(['h1', 'h3']);
    expect(next.rows[1]).toEqual(['a', 'c']);
  });

  it('最後の 1 列は削除できない', () => {
    expectTableError(() => table([['a']], ['none']).deleteColumns(cols(0)), 'lastColumnNotDeletable');
  });

  it('無い列は削除できない', () => {
    expectTableError(() => base().deleteColumns(cols(3)), 'noSuchColumn');
  });

  it('元の表を変更しない', () => {
    const t = base();
    t.deleteColumns(cols(0));
    expect(t.alignments.length).toBe(3);
  });
});

describe('insertColumns / extractColumns / deleteColumns（列のコピー / 貼り付け / 切り取り）', () => {
  const two: ColumnData[] = [
    { cells: ['x1', 'x2', 'x3'], alignment: 'center' },
    { cells: ['y1', 'y2', 'y3'], alignment: 'left' },
  ];

  it('insertColumns は複数列を指定位置へ順に差し込み、配置も一緒に入る', () => {
    const next = base().insertColumns(1, two);
    expect(next.alignments).toEqual(['none', 'center', 'left', 'center', 'right']);
    expect(next.rows[0]).toEqual(['h1', 'x1', 'y1', 'h2', 'h3']);
    expect(next.rows[2]).toEqual(['d', 'x3', 'y3', 'e', 'f']);
  });

  it('insertColumns は左端（0）と右端（列数）にも入り、範囲外は丸める。空配列なら変わらない', () => {
    expect(base().insertColumns(0, two).rows[0]).toEqual(['x1', 'y1', 'h1', 'h2', 'h3']);
    expect(base().insertColumns(3, two).rows[0]).toEqual(['h1', 'h2', 'h3', 'x1', 'y1']);
    expect(base().insertColumns(99, two).rows[0]).toEqual(['h1', 'h2', 'h3', 'x1', 'y1']);
    expect(base().insertColumns(1, [])).toEqual(base());
  });

  it('[受入基準] 行数が違う列は貼り付けられない（コピー元 N 行 / この表 M 行）', () => {
    expectTableError(() => base().insertColumns(1, [{ cells: ['a', 'b'], alignment: 'none' }]), 'rowCountMismatch', {
      sourceRows: 2,
      tableRows: 3,
    });
    expectTableError(
      () => base().insertColumns(1, [two[0]!, { cells: ['a', 'b', 'c', 'd'], alignment: 'none' }]),
      'rowCountMismatch',
      { sourceRows: 4, tableRows: 3 }
    );
  });

  it('insertEmptyColumn は insertColumns の 1 列の形（配置 none・空セル）', () => {
    expect(base().insertEmptyColumn(1)).toEqual(base().insertColumns(1, [{ cells: ['', '', ''], alignment: 'none' }]));
  });

  it('extractColumns は列番号ごとにセル列と配置を返す（昇順・重複除去）', () => {
    const out = base().extractColumns(cols(2, 0, 2));
    expect(out).toEqual([
      { cells: ['h1', 'a', 'd'], alignment: 'none' },
      { cells: ['h3', 'c', 'f'], alignment: 'right' },
    ]);
  });

  it('extractColumns は無い列を拒否し、返した列を書き換えても表は変わらない', () => {
    expectTableError(() => base().extractColumns(cols(3)), 'noSuchColumn');
    expectTableError(() => base().extractColumns(cols(-1)), 'noSuchColumn');
    const t = base();
    const out = t.extractColumns(cols(1));
    (out[0]!.cells as string[])[0] = 'changed';
    expect(t.rows[0]).toEqual(['h1', 'h2', 'h3']);
  });

  it('deleteColumns は範囲の列と配置をまとめて削除する', () => {
    const next = base().deleteColumns(cols(0, 2));
    expect(next.alignments).toEqual(['center']);
    expect(next.rows).toEqual([['h2'], ['b'], ['e']]);
    expect(base().deleteColumns(cols(1, 1))).toEqual(base().deleteColumns(cols(1))); // 重複は 1 回
  });

  it('deleteColumns は全列の指定と無い列を拒否する（最後の 1 列は残す）', () => {
    expectTableError(() => base().deleteColumns(cols(0, 1, 2)), 'lastColumnNotDeletable');
    expectTableError(() => table([['a']], ['none']).deleteColumns(cols(0)), 'lastColumnNotDeletable');
    expectTableError(() => base().deleteColumns(cols(0, 3)), 'noSuchColumn');
  });

  it('切り取り → 貼り付け（extractColumns → deleteColumns → insertColumns）で元に戻る', () => {
    const t = base();
    const cut = t.extractColumns(cols(1, 2));
    const after = t.deleteColumns(cols(1, 2));
    expect(after.alignments).toEqual(['none']);
    expect(after.insertColumns(1, cut)).toEqual(t);
    expect(t).toEqual(base()); // 元の表は不変
  });

  it('[受入基準] insertColumns は値を正規化する（CRLF・単独 CR・前後空白。外部由来の値の入口）', () => {
    const next = base().insertColumns(3, [{ cells: [' h ', '1\r\n2', '1\r2'], alignment: 'none' }]);
    expect(next.rows.map((r) => r[3])).toEqual(['h', '1\n2', '1\n2']);
  });
});

describe('setAlignment（F2 / F3 / F4）', () => {
  it('指定した列だけの配置を変え、rows は変えない', () => {
    const next = base().setAlignment(cols(0), 'left');
    expect(next.alignments).toEqual(['left', 'center', 'right']);
    expect(next.rows).toEqual(base().rows);
  });

  it('複数列（重複・逆順も）をまとめて揃える', () => {
    expect(base().setAlignment(cols(2, 0, 2), 'center').alignments).toEqual(['center', 'center', 'center']);
    expect(base().setAlignment(cols(1), 'none').alignments).toEqual(['none', 'none', 'right']);
  });

  it('無い列は拒否する', () => {
    expectTableError(() => base().setAlignment(cols(3), 'left'), 'noSuchColumn');
    expectTableError(() => base().setAlignment(cols(-1), 'left'), 'noSuchColumn');
  });

  it('元の表を変更しない', () => {
    const t = base();
    t.setAlignment(cols(0, 1, 2), 'right');
    expect(t.alignments).toEqual(['none', 'center', 'right']);
  });
});

describe('clearColumns（Delete / BackSpace の範囲クリア）', () => {
  it('指定した列の見出し行を含む全セルを空にし、列と配置は残す', () => {
    const next = base().clearColumns(cols(1, 2));
    expect(next.rows).toEqual([['h1', '', ''], ['a', '', ''], ['d', '', '']]);
    expect(next.alignments).toEqual(['none', 'center', 'right']);
  });

  it('全列を指定すると全セルが空になる（TED001 は呼び出し側が案内）', () => {
    const next = base().clearColumns(cols(0, 1, 2));
    expect(next.rows.every((row) => row.every((v) => v === ''))).toBe(true);
    expect(next.alignments.length).toBe(3);
  });

  it('無い列は拒否し、元の表を変更しない', () => {
    expectTableError(() => base().clearColumns(cols(3)), 'noSuchColumn');
    const t = base();
    t.clearColumns(cols(0));
    expect(t).toEqual(base());
  });
});

describe('pasteBlock（ブロック貼り付け）', () => {
  it('同じ大きさなら上書きだけで表は広がらない', () => {
    const next = base().pasteBlock({ row: 1, column: 1 }, [['X', 'Y'], ['Z', 'W']]);
    expect(next.rows).toEqual([['h1', 'h2', 'h3'], ['a', 'X', 'Y'], ['d', 'Z', 'W']]);
    expect(next.alignments).toEqual(['none', 'center', 'right']);
  });

  it('はみ出す分だけ行と列を足し、新しい列の配置は none', () => {
    const next = base().pasteBlock({ row: 2, column: 2 }, [['1', '2'], ['3', '4']]);
    expect(next.rows).toEqual([
      ['h1', 'h2', 'h3', ''],
      ['a', 'b', 'c', ''],
      ['d', 'e', '1', '2'],
      ['', '', '3', '4'],
    ]);
    expect(next.alignments).toEqual(['none', 'center', 'right', 'none']);
  });

  it('空の 1 セルの表に 3 × 4 を貼ると表が丸ごとできる（新規表の主動線）', () => {
    const block = [
      ['h1', 'h2', 'h3', 'h4'],
      ['1', '2', '3', '4'],
      ['5', '6', '7', '8'],
    ];
    const next = Table.empty().pasteBlock({ row: 0, column: 0 }, block);
    expect(next.rows).toEqual(block);
    expect(next.alignments).toEqual(['none', 'none', 'none', 'none']);
  });

  it('値は正規化される（CRLF・単独 CR・前後空白）', () => {
    const next = base().pasteBlock({ row: 0, column: 0 }, [[' x ', '1\r\n2'], ['1\r2', '']]);
    expect(next.rows[0]!.slice(0, 2)).toEqual(['x', '1\n2']);
    expect(next.rows[1]!.slice(0, 2)).toEqual(['1\n2', '']);
  });

  it('1 × 1 の block は現在セルへの値の設定と同じ', () => {
    expect(base().pasteBlock({ row: 1, column: 1 }, [['X']])).toEqual(base().setCell({ row: 1, column: 1 }, 'X'));
  });

  it('位置は表の中へ丸め、空の block なら変わらない', () => {
    expect(base().pasteBlock({ row: 99, column: 99 }, [['X']]).rows[2]![2]).toBe('X');
    expect(base().pasteBlock({ row: 0, column: 0 }, [])).toEqual(base());
    expect(base().pasteBlock({ row: 0, column: 0 }, [[]])).toEqual(base());
  });

  it('[受入基準] 上限（1000 行 × 100 列）を超える貼り付けは拒否する', () => {
    expect(PASTE_MAX_ROWS).toBe(1000);
    expect(PASTE_MAX_COLS).toBe(100);
    const tall = Array.from({ length: PASTE_MAX_ROWS + 1 }, () => ['x']);
    expectTableError(() => base().pasteBlock({ row: 0, column: 0 }, tall), 'pasteTooLarge', {
      maxRows: 1000,
      maxColumns: 100,
    });
    const wide = [new Array<string>(PASTE_MAX_COLS + 1).fill('x')];
    expectTableError(() => base().pasteBlock({ row: 0, column: 0 }, wide), 'pasteTooLarge', {
      maxRows: 1000,
      maxColumns: 100,
    });
    // ちょうど上限は通る
    const limit = Array.from({ length: PASTE_MAX_ROWS }, () => new Array<string>(PASTE_MAX_COLS).fill('x'));
    expect(base().pasteBlock({ row: 0, column: 0 }, limit).rows.length).toBe(PASTE_MAX_ROWS);
  });

  it('元の表を変更しない', () => {
    const t = base();
    t.pasteBlock({ row: 2, column: 2 }, [['1', '2'], ['3', '4']]);
    expect(t).toEqual(base());
  });
});

describe('clamp（位置を表の中へ収める）', () => {
  it('表の外へは出ない', () => {
    expect(base().clamp({ row: -5, column: -5 })).toEqual({ row: 0, column: 0 });
    expect(base().clamp({ row: 99, column: 99 })).toEqual({ row: 2, column: 2 });
  });

  it('隣のセルへの移動は、端で止まる', () => {
    expect(base().clamp({ row: 2, column: 1 })).toEqual({ row: 2, column: 1 });
    expect(base().clamp({ row: -1, column: -1 })).toEqual({ row: 0, column: 0 });
    expect(base().clamp({ row: 3, column: 3 })).toEqual({ row: 2, column: 2 });
  });
});

describe('isEmpty（表が空か）', () => {
  it('空の 1 セルだけの表は空', () => {
    expect(Table.empty().isEmpty).toBe(true);
  });

  it('前後の空白だけのセルは空として数える', () => {
    const table = Table.create(
      [
        ['  ', ''],
        ['\t', ' '],
      ],
      ['none', 'none']
    );
    expect(table.isEmpty).toBe(true);
  });

  it('1 つでも値のあるセルがあれば空ではない（見出し行でも本体の行でも）', () => {
    expect(Table.create([['x', ''], ['', '']], ['none', 'none']).isEmpty).toBe(false);
    expect(Table.create([['', ''], ['', 'y']], ['none', 'none']).isEmpty).toBe(false);
  });
});

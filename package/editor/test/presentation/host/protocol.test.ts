import { TABLE_COMMANDS } from '@ted/core';
import { describe, expect, it } from 'vitest';
import { parseWebviewMessage, TableOpName, toTableCommand } from '../../../src/presentation/host/protocol';

describe('parseWebviewMessage（webview → host の検証）', () => {
  it('10 種のメッセージを受理する', () => {
    const messages: unknown[] = [
      { type: 'ready' },
      { type: 'op', name: 'deleteCol' },
      { type: 'cursor', row: 0, column: 3 },
      { type: 'setCell', row: 1, column: 2, value: 'あ' },
      { type: 'editing', active: true },
      { type: 'undo' },
      { type: 'redo' },
      { type: 'save', close: false },
      { type: 'copy' },
      { type: 'paste', row: 0, column: 0, text: 'a\tb\r\nc\td' },
    ];
    for (const msg of messages) {
      expect(parseWebviewMessage(msg), JSON.stringify(msg)).toEqual(msg);
    }
  });

  it('空文字のセル値も受理する（Delete でセルを空にする経路）', () => {
    expect(parseWebviewMessage({ type: 'setCell', row: 0, column: 0, value: '' })).toEqual({
      type: 'setCell',
      row: 0,
      column: 0,
      value: '',
    });
  });

  it('editing は真偽どちらも受理する（編集の開始と終了）', () => {
    for (const active of [true, false]) {
      expect(parseWebviewMessage({ type: 'editing', active })).toEqual({ type: 'editing', active });
    }
  });

  it('op は 12 種の操作名だけを受理する（Webview が発火元）', () => {
    for (const name of [
      'insertCol',
      'insertColLeft',
      'deleteCol',
      'copyCol',
      'pasteCol',
      'insertRowAbove',
      'insertRowBelow',
      'deleteRow',
      'alignLeft',
      'alignCenter',
      'alignRight',
      'clearCols',
    ]) {
      expect(parseWebviewMessage({ type: 'op', name })).toEqual({ type: 'op', name });
    }
    expect(parseWebviewMessage({ type: 'op', name: 'dropTable' })).toBeNull();
    expect(parseWebviewMessage({ type: 'op', name: 'toggleRange' })).toBeNull(); // Ctrl+M は Webview 内で完結し host へ送らない
    expect(parseWebviewMessage({ type: 'op', name: 'selectAll' })).toBeNull(); // Ctrl+A も Webview 内で完結（範囲の状態は Webview が持つ）
    expect(parseWebviewMessage({ type: 'op', name: 'clearCells' })).toBeNull(); // 名前は core / op / コマンドで「列」に揃える（判断 19）
    expect(parseWebviewMessage({ type: 'op' })).toBeNull();
    expect(parseWebviewMessage({ type: 'op', name: 'deleteCol', extra: 1 })).toBeNull();
  });

  it('paste は row / column / text を必須とし、空文字の text も受理する。copy は type だけ', () => {
    expect(parseWebviewMessage({ type: 'paste', row: 2, column: 1, text: '' })).toEqual({ type: 'paste', row: 2, column: 1, text: '' });
    expect(parseWebviewMessage({ type: 'paste', row: 0, column: 0 })).toBeNull(); // text 欠落
    expect(parseWebviewMessage({ type: 'paste', row: -1, column: 0, text: 'x' })).toBeNull(); // 負数
    expect(parseWebviewMessage({ type: 'paste', row: 0, column: 0, text: 3 })).toBeNull(); // 型違い
    expect(parseWebviewMessage({ type: 'paste', row: 0, column: 0, text: 'x', extra: 1 })).toBeNull(); // 余剰
    expect(parseWebviewMessage({ type: 'copy', text: 'x' })).toBeNull(); // copy は中身を運ばない（host が書く）
  });

  it('paste の html は任意。付けても付けなくても通り、型違いと未知のキーは落ちる', () => {
    const html = '<html><body><!--StartFragment--><table><tr><td>a</td></tr></table><!--EndFragment--></body></html>';
    expect(parseWebviewMessage({ type: 'paste', row: 0, column: 0, text: 'a', html })).toEqual({ type: 'paste', row: 0, column: 0, text: 'a', html });
    expect(parseWebviewMessage({ type: 'paste', row: 0, column: 0, text: 'a' })).toEqual({ type: 'paste', row: 0, column: 0, text: 'a' });
    expect(parseWebviewMessage({ type: 'paste', row: 0, column: 0, text: 'a', html: 1 })).toBeNull(); // 型違い
    expect(parseWebviewMessage({ type: 'paste', row: 0, column: 0, text: 'a', html, rtf: 'x' })).toBeNull(); // 未知のキー
  });

  it('cursor は selection（Ctrl+M の列範囲・省略可）を受理し、負数 / 小数 / 型違いは拒否する', () => {
    expect(parseWebviewMessage({ type: 'cursor', row: 1, column: 2, selection: [1, 2, 3] })).toEqual({
      type: 'cursor',
      row: 1,
      column: 2,
      selection: [1, 2, 3],
    });
    expect(parseWebviewMessage({ type: 'cursor', row: 1, column: 2, selection: [] })).toEqual({ type: 'cursor', row: 1, column: 2, selection: [] });
    expect(parseWebviewMessage({ type: 'cursor', row: 1, column: 2 })).toEqual({ type: 'cursor', row: 1, column: 2 });
    expect(parseWebviewMessage({ type: 'cursor', row: 1, column: 2, selection: [-1] })).toBeNull();
    expect(parseWebviewMessage({ type: 'cursor', row: 1, column: 2, selection: [0.5] })).toBeNull();
    expect(parseWebviewMessage({ type: 'cursor', row: 1, column: 2, selection: ['1'] })).toBeNull();
    expect(parseWebviewMessage({ type: 'cursor', row: 1, column: 2, selection: 3 })).toBeNull();
  });

  it('未知の type は null（無視）', () => {
    expect(parseWebviewMessage({ type: 'eval' })).toBeNull();
    expect(parseWebviewMessage({})).toBeNull();
    expect(parseWebviewMessage(null)).toBeNull();
    expect(parseWebviewMessage('cursor')).toBeNull();
  });

  it('キーが欠けていれば null', () => {
    expect(parseWebviewMessage({ type: 'cursor', row: 0 })).toBeNull();
    expect(parseWebviewMessage({ type: 'setCell', row: 0, column: 0 })).toBeNull();
    expect(parseWebviewMessage({ type: 'save' })).toBeNull();
  });

  it('余計なキーがあれば null（strictObject）', () => {
    expect(parseWebviewMessage({ type: 'ready', extra: 1 })).toBeNull();
    expect(parseWebviewMessage({ type: 'cursor', row: 0, column: 0, extra: 'x' })).toBeNull();
  });

  it('負数・小数・型違いは null', () => {
    expect(parseWebviewMessage({ type: 'cursor', row: -1, column: 0 })).toBeNull();
    expect(parseWebviewMessage({ type: 'cursor', row: 0.5, column: 0 })).toBeNull();
    expect(parseWebviewMessage({ type: 'cursor', row: '0', column: 0 })).toBeNull();
    expect(parseWebviewMessage({ type: 'setCell', row: 0, column: 0, value: 3 })).toBeNull();
    expect(parseWebviewMessage({ type: 'editing', active: 'yes' })).toBeNull();
  });
});

describe('toTableCommand（メッセージの操作の名前 → core の操作の名前）', () => {
  it('すべての操作の名前が、core の操作の名前にちょうど 1 つずつ写る（1 対 1）', () => {
    const names = TableOpName.options;
    const commands = names.map(toTableCommand);
    expect(new Set(commands).size).toBe(names.length);
    expect([...commands].sort()).toEqual([...TABLE_COMMANDS].sort());
  });

  it('名前を変えた 6 つは、機能設計書の対応表のとおりに写る', () => {
    expect(toTableCommand('insertCol')).toBe('insertColumnRight');
    expect(toTableCommand('insertColLeft')).toBe('insertColumnLeft');
    expect(toTableCommand('copyCol')).toBe('copyColumns');
    expect(toTableCommand('pasteCol')).toBe('pasteColumns');
    expect(toTableCommand('deleteCol')).toBe('cutColumns');
    expect(toTableCommand('clearCols')).toBe('clearColumns');
  });
});

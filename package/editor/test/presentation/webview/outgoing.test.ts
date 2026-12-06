import { describe, expect, it } from 'vitest';
import { parseWebviewMessage } from '../../../src/presentation/host/protocol';
import { cursorMessage, pasteMessage, setCellMessage } from '../../../src/presentation/webview/outgoing';

describe('cursorMessage（カーソルと列の範囲のミラー）', () => {
  it('範囲が無ければ selection を載せない', () => {
    expect(cursorMessage({ row: 1, column: 2 }, undefined)).toEqual({ type: 'cursor', row: 1, column: 2 });
  });

  it('範囲があれば selection に列番号の並びを載せる（空の並びも載せる）', () => {
    expect(cursorMessage({ row: 1, column: 2 }, [0, 1, 2])).toEqual({ type: 'cursor', row: 1, column: 2, selection: [0, 1, 2] });
    expect(cursorMessage({ row: 0, column: 0 }, [])).toEqual({ type: 'cursor', row: 0, column: 0, selection: [] });
  });
});

describe('setCellMessage（セルの確定）', () => {
  it('位置と値を載せる', () => {
    expect(setCellMessage({ row: 2, column: 0 }, 'あ')).toEqual({ type: 'setCell', row: 2, column: 0, value: 'あ' });
  });
});

describe('pasteMessage（貼り付け）', () => {
  it('HTML 形式が空なら html を載せない', () => {
    expect(pasteMessage({ row: 0, column: 1 }, 'a\tb', '')).toEqual({ type: 'paste', row: 0, column: 1, text: 'a\tb' });
  });

  it('HTML 形式があれば html を載せる', () => {
    expect(pasteMessage({ row: 0, column: 1 }, 'a', '<table></table>')).toEqual({
      type: 'paste',
      row: 0,
      column: 1,
      text: 'a',
      html: '<table></table>',
    });
  });
});

describe('組み立てたメッセージは、拡張ホストの検証を通る', () => {
  it('cursor・setCell・paste のどれも parseWebviewMessage が受理する', () => {
    for (const message of [
      cursorMessage({ row: 1, column: 2 }, undefined),
      cursorMessage({ row: 1, column: 2 }, [1, 2]),
      setCellMessage({ row: 0, column: 0 }, ''),
      pasteMessage({ row: 0, column: 0 }, 'x', ''),
      pasteMessage({ row: 0, column: 0 }, 'x', '<b>x</b>'),
    ]) {
      expect(parseWebviewMessage(message)).toEqual(message);
    }
  });
});

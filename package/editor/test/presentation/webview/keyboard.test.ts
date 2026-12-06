import { describe, expect, it } from 'vitest';
import {
  beforeInputOp,
  captureKeyAction,
  isComposingKey,
  keydownAction,
  type KeyInput,
  type KeydownContext,
} from '../../../src/presentation/webview/keyboard';

/** 修飾キーなしの打鍵 */
function key(k: string, over: Partial<KeyInput> = {}): KeyInput {
  return { ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, key: k, ...over };
}

/** Ctrl つきの打鍵（code で判定する） */
function ctrl(code: string, k: string, over: Partial<KeyInput> = {}): KeyInput {
  return key(k, { ctrlKey: true, code, ...over });
}

const selecting: KeydownContext = { editing: false, hasSelection: false, inBar: false };
const withSelection: KeydownContext = { editing: false, hasSelection: true, inBar: false };
const editing: KeydownContext = { editing: true, hasSelection: false, inBar: false };

describe('isComposingKey（日本語入力の変換中の打鍵）', () => {
  it('isComposing・keyCode 229・key が Process のどれかなら変換中', () => {
    expect(isComposingKey(key('a', { isComposing: true }))).toBe(true);
    expect(isComposingKey(key('a', { keyCode: 229 }))).toBe(true);
    expect(isComposingKey(key('Process'))).toBe(true);
    expect(isComposingKey(key('a'))).toBe(false);
  });
});

describe('captureKeyAction（capture 段階の keydown）', () => {
  it('Ctrl の構造操作は op になる（Ctrl+L・Ctrl+Shift+V・Ctrl+BackSpace）', () => {
    expect(captureKeyAction(ctrl('KeyL', 'l'), false)).toEqual({ kind: 'op', name: 'insertCol' });
    expect(captureKeyAction(ctrl('KeyV', 'V', { shiftKey: true }), false)).toEqual({ kind: 'op', name: 'pasteCol' });
    expect(captureKeyAction(ctrl('Backspace', 'Backspace'), false)).toEqual({ kind: 'op', name: 'deleteCol' });
  });

  it('Ctrl+M は列の範囲の切り替え、Ctrl+A は全列で、host へは送らない', () => {
    expect(captureKeyAction(ctrl('KeyM', 'm'), false)).toEqual({ kind: 'toggleSelection' });
    expect(captureKeyAction(ctrl('KeyA', 'a'), false)).toEqual({ kind: 'selectAllColumns' });
  });

  it('修飾なしの F2〜F4 は配置の op になる', () => {
    expect(captureKeyAction(key('F2', { code: 'F2' }), false)).toEqual({ kind: 'op', name: 'alignLeft' });
    expect(captureKeyAction(key('F4', { code: 'F4' }), false)).toEqual({ kind: 'op', name: 'alignRight' });
  });

  it('拡大縮小（Ctrl+= / - / 0）は方向を返し、編集中でも効く', () => {
    expect(captureKeyAction(ctrl('Equal', '='), false)).toEqual({ kind: 'zoom', direction: 1 });
    expect(captureKeyAction(ctrl('Minus', '-'), true)).toEqual({ kind: 'zoom', direction: -1 });
    expect(captureKeyAction(ctrl('Digit0', '0'), false)).toEqual({ kind: 'zoom', direction: 0 });
  });

  it('変換中の拡大縮小のキーは、日本語入力のものとして何もしない', () => {
    expect(captureKeyAction(ctrl('Equal', '=', { isComposing: true }), false)).toEqual({ kind: 'none' });
  });

  it('編集中は、構造操作・範囲・配置のどれも何もしない（入力欄の既定に任せる）', () => {
    expect(captureKeyAction(ctrl('KeyL', 'l'), true)).toEqual({ kind: 'none' });
    expect(captureKeyAction(ctrl('KeyA', 'a'), true)).toEqual({ kind: 'none' });
    expect(captureKeyAction(key('F2', { code: 'F2' }), true)).toEqual({ kind: 'none' });
  });

  it('選択中に変換が始まっている F キーは、日本語入力のものとして何もしない', () => {
    expect(captureKeyAction(key('F2', { code: 'F2', isComposing: true }), false)).toEqual({ kind: 'none' });
  });

  it('変換中でも Ctrl の構造操作は効く（code で判定できるもの）', () => {
    expect(captureKeyAction(ctrl('KeyD', 'Process', { isComposing: true }), false)).toEqual({ kind: 'op', name: 'insertRowBelow' });
  });

  it('対象外のキー（修飾なしの文字、Ctrl+Z、Ctrl+Alt+T）は何もしない', () => {
    expect(captureKeyAction(key('a'), false)).toEqual({ kind: 'none' });
    expect(captureKeyAction(ctrl('KeyZ', 'z'), false)).toEqual({ kind: 'none' });
    expect(captureKeyAction(ctrl('KeyT', 't', { altKey: true }), false)).toEqual({ kind: 'none' });
  });
});

describe('keydownAction（選択中）', () => {
  it('矢印と Tab は移動し、既定の動きを止める', () => {
    expect(keydownAction(key('ArrowRight'), selecting)).toEqual({ action: { kind: 'move', rows: 0, columns: 1 }, preventDefault: true });
    expect(keydownAction(key('ArrowLeft'), selecting)).toEqual({ action: { kind: 'move', rows: 0, columns: -1 }, preventDefault: true });
    expect(keydownAction(key('ArrowDown'), selecting)).toEqual({ action: { kind: 'move', rows: 1, columns: 0 }, preventDefault: true });
    expect(keydownAction(key('ArrowUp'), selecting)).toEqual({ action: { kind: 'move', rows: -1, columns: 0 }, preventDefault: true });
    expect(keydownAction(key('Tab'), selecting)).toEqual({ action: { kind: 'move', rows: 0, columns: 1 }, preventDefault: true });
    expect(keydownAction(key('Tab', { shiftKey: true }), selecting)).toEqual({
      action: { kind: 'move', rows: 0, columns: -1 },
      preventDefault: true,
    });
  });

  it('Enter は現在のセルの値から編集を始める', () => {
    expect(keydownAction(key('Enter'), selecting)).toEqual({ action: { kind: 'editCell' }, preventDefault: true });
  });

  it('印字キーは空の値から編集を始め、既定の動きを止めない（その 1 文字が入力欄に入る）', () => {
    expect(keydownAction(key('a'), selecting)).toEqual({ action: { kind: 'typeIntoCell' }, preventDefault: false });
    expect(keydownAction(key('あ'), selecting)).toEqual({ action: { kind: 'typeIntoCell' }, preventDefault: false });
  });

  it('日本語入力の変換が始まったら、入力欄に触らずに編集へ移り、既定の動きを止めない', () => {
    expect(keydownAction(key('Process'), selecting)).toEqual({ action: { kind: 'editByComposition' }, preventDefault: false });
  });

  it('Delete と BackSpace は、範囲が無ければ現在のセルを、あれば範囲の列を空にする', () => {
    expect(keydownAction(key('Delete'), selecting)).toEqual({ action: { kind: 'clearCell' }, preventDefault: true });
    expect(keydownAction(key('Backspace'), selecting)).toEqual({ action: { kind: 'clearCell' }, preventDefault: true });
    expect(keydownAction(key('Delete'), withSelection)).toEqual({ action: { kind: 'clearColumns' }, preventDefault: true });
    expect(keydownAction(key('Backspace'), withSelection)).toEqual({ action: { kind: 'clearColumns' }, preventDefault: true });
  });

  it('Esc は、範囲があれば解除し、無ければ何もしない（既定の動きも止めない）', () => {
    expect(keydownAction(key('Escape'), withSelection)).toEqual({ action: { kind: 'clearSelection' }, preventDefault: true });
    expect(keydownAction(key('Escape'), selecting)).toEqual({ action: { kind: 'none' }, preventDefault: false });
  });

  it('印字キーでない名前つきのキー（Home・F5 など）は何もしない', () => {
    expect(keydownAction(key('Home'), selecting)).toEqual({ action: { kind: 'none' }, preventDefault: false });
    expect(keydownAction(key('F5'), selecting)).toEqual({ action: { kind: 'none' }, preventDefault: false });
  });
});

describe('keydownAction（選択中・作業前の分岐の残り）', () => {
  it('Shift+Enter も、選択中なら現在のセルの値から編集を始める（Enter で Shift を見ない）', () => {
    expect(keydownAction(key('Enter', { shiftKey: true }), selecting)).toEqual({ action: { kind: 'editCell' }, preventDefault: true });
  });

  it('変換中の打鍵は、キーにかかわらず入力欄に触らずに編集へ移る（Esc・Delete・矢印も）', () => {
    for (const k of ['Escape', 'Delete', 'ArrowRight']) {
      expect(keydownAction(key(k, { isComposing: true }), withSelection)).toEqual({ action: { kind: 'editByComposition' }, preventDefault: false });
    }
  });

  it('keyCode 229 と isComposing の打鍵も、変換中として編集へ移る', () => {
    expect(keydownAction(key('a', { keyCode: 229 }), selecting)).toEqual({ action: { kind: 'editByComposition' }, preventDefault: false });
    expect(keydownAction(key('a', { isComposing: true }), selecting)).toEqual({ action: { kind: 'editByComposition' }, preventDefault: false });
  });
});

describe('keydownAction（編集中）', () => {
  it('Enter は確定して下へ、Tab は右へ、Shift+Tab は左へ移る', () => {
    expect(keydownAction(key('Enter'), editing)).toEqual({ action: { kind: 'commitEdit', rows: 1, columns: 0 }, preventDefault: true });
    expect(keydownAction(key('Tab'), editing)).toEqual({ action: { kind: 'commitEdit', rows: 0, columns: 1 }, preventDefault: true });
    expect(keydownAction(key('Tab', { shiftKey: true }), editing)).toEqual({
      action: { kind: 'commitEdit', rows: 0, columns: -1 },
      preventDefault: true,
    });
  });

  it('Shift+Enter はセルの中の改行で、何もしない（textarea の既定に任せる）', () => {
    expect(keydownAction(key('Enter', { shiftKey: true }), editing)).toEqual({ action: { kind: 'none' }, preventDefault: false });
  });

  it('Esc は編集を取り消す', () => {
    expect(keydownAction(key('Escape'), editing)).toEqual({ action: { kind: 'cancelEdit' }, preventDefault: true });
  });

  it('変換中の Enter と Esc は日本語入力のもので、何もしない', () => {
    expect(keydownAction(key('Enter', { isComposing: true }), editing)).toEqual({ action: { kind: 'none' }, preventDefault: false });
    expect(keydownAction(key('Escape', { keyCode: 229 }), editing)).toEqual({ action: { kind: 'none' }, preventDefault: false });
  });

  it('矢印・Delete・印字キーは、入力欄の既定（キャレットの移動と文字の入力）に任せる', () => {
    for (const k of ['ArrowRight', 'ArrowUp', 'Delete', 'Backspace', 'a']) {
      expect(keydownAction(key(k), editing)).toEqual({ action: { kind: 'none' }, preventDefault: false });
    }
  });
});

describe('keydownAction（どの状態でも素通りするもの）', () => {
  it('修飾キーつき（Ctrl・Alt・Meta）は host の領分で、何もしない', () => {
    expect(keydownAction(key('ArrowRight', { ctrlKey: true }), selecting).action).toEqual({ kind: 'none' });
    expect(keydownAction(key('Enter', { altKey: true }), editing).action).toEqual({ kind: 'none' });
    expect(keydownAction(key('a', { metaKey: true }), selecting).action).toEqual({ kind: 'none' });
  });

  it('下部バーにフォーカスがあるときは、Enter も Esc も素通りする（ボタンの既定の動きを殺さない）', () => {
    const inBar: KeydownContext = { editing: false, hasSelection: true, inBar: true };
    expect(keydownAction(key('Enter'), inBar)).toEqual({ action: { kind: 'none' }, preventDefault: false });
    expect(keydownAction(key('Escape'), inBar)).toEqual({ action: { kind: 'none' }, preventDefault: false });
  });

  it('編集中でも、下部バーにフォーカスがあれば Enter は素通りする（確定しない）', () => {
    const editingInBar: KeydownContext = { editing: true, hasSelection: false, inBar: true };
    expect(keydownAction(key('Enter'), editingInBar)).toEqual({ action: { kind: 'none' }, preventDefault: false });
  });
});

describe('beforeInputOp（keydown の保険）', () => {
  it('選択中の単語の削除は、列と行の削除になる', () => {
    expect(beforeInputOp('deleteWordBackward', false)).toBe('deleteCol');
    expect(beforeInputOp('deleteWordForward', false)).toBe('deleteRow');
  });

  it('編集中は入力欄の既定（単語の削除）に任せる', () => {
    expect(beforeInputOp('deleteWordBackward', true)).toBeUndefined();
  });

  it('対象外の入力の種類は何もしない', () => {
    expect(beforeInputOp('insertText', false)).toBeUndefined();
    expect(beforeInputOp(undefined, false)).toBeUndefined();
  });
});

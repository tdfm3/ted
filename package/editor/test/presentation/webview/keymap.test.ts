import { describe, expect, it } from 'vitest';
import { ctrlOpOf, inputTypeOpOf, plainOpOf, zoomOpOf, type KeyLike } from '../../../src/presentation/webview/keymap';

function key(partial: Partial<KeyLike>): KeyLike {
  return { ctrlKey: true, altKey: false, metaKey: false, shiftKey: false, ...partial };
}

function plain(partial: Partial<KeyLike>): KeyLike {
  return { ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...partial };
}

describe('ctrlOpOf（行 / 列の構造操作のキー判定）', () => {
  it('[CURRENT-KEYS] 物理キー（code）で Ctrl 単独の 7 種を判定する', () => {
    expect(ctrlOpOf(key({ code: 'KeyL', key: 'l' }))).toBe('insertCol');
    expect(ctrlOpOf(key({ code: 'KeyU', key: 'u' }))).toBe('insertRowAbove');
    expect(ctrlOpOf(key({ code: 'KeyD', key: 'd' }))).toBe('insertRowBelow');
    expect(ctrlOpOf(key({ code: 'KeyM', key: 'm' }))).toBe('toggleRange');
    expect(ctrlOpOf(key({ code: 'KeyA', key: 'a' }))).toBe('selectAll');
    expect(ctrlOpOf(key({ code: 'Backspace', key: 'Backspace' }))).toBe('deleteCol');
    expect(ctrlOpOf(key({ code: 'Delete', key: 'Delete' }))).toBe('deleteRow');
    // Ctrl+A は code が取れなくても key で拾え、IME で key が化けても code で拾える
    expect(ctrlOpOf(key({ key: 'A' }))).toBe('selectAll');
    expect(ctrlOpOf(key({ code: 'KeyA', key: 'Process' }))).toBe('selectAll');
    // Ctrl+Shift+A は対象外
    expect(ctrlOpOf(key({ shiftKey: true, code: 'KeyA', key: 'A' }))).toBeUndefined();
  });

  it('[CURRENT-KEYS] Ctrl+Shift の 3 種（L=左に追加 / C=コピー / V=貼り付け）を判定する', () => {
    expect(ctrlOpOf(key({ shiftKey: true, code: 'KeyL', key: 'L' }))).toBe('insertColLeft');
    expect(ctrlOpOf(key({ shiftKey: true, code: 'KeyC', key: 'C' }))).toBe('copyCol');
    expect(ctrlOpOf(key({ shiftKey: true, code: 'KeyV', key: 'V' }))).toBe('pasteCol');
    // code が取れないときは key（大文字）で拾う
    expect(ctrlOpOf(key({ shiftKey: true, key: 'L' }))).toBe('insertColLeft');
    expect(ctrlOpOf(key({ shiftKey: true, key: 'v' }))).toBe('pasteCol');
    // IME で key が Process へ化けても code で拾える
    expect(ctrlOpOf(key({ shiftKey: true, code: 'KeyV', key: 'Process' }))).toBe('pasteCol');
  });

  it('Shift の有無で表が切り替わる（Ctrl+Shift+U / D / BackSpace / M は対象外。Ctrl+Shift+M は keybindings の問題パネル）', () => {
    for (const code of ['KeyU', 'KeyD', 'KeyM', 'Backspace', 'Delete']) {
      expect(ctrlOpOf(key({ shiftKey: true, code, key: code })), code).toBeUndefined();
    }
    // Shift 無しの C / V は文字列のコピー / 貼り付け（VS Code）なので対象外
    expect(ctrlOpOf(key({ code: 'KeyC', key: 'c' }))).toBeUndefined();
    expect(ctrlOpOf(key({ code: 'KeyV', key: 'v' }))).toBeUndefined();
  });

  it('[REGRESSION] IME で key が Process へ化けても code で拾える', () => {
    // 日本語入力が有効なとき、入力欄にフォーカスがあると key が 'Process'（keyCode 229）になる
    expect(ctrlOpOf(key({ code: 'Backspace', key: 'Process' }))).toBe('deleteCol');
    expect(ctrlOpOf(key({ code: 'Delete', key: 'Process' }))).toBe('deleteRow');
    expect(ctrlOpOf(key({ code: 'KeyL', key: 'Process' }))).toBe('insertCol');
  });

  it('code が取れないときは key で拾う（大文字・CapsLock も）', () => {
    expect(ctrlOpOf(key({ key: 'l' }))).toBe('insertCol');
    expect(ctrlOpOf(key({ key: 'L' }))).toBe('insertCol');
    expect(ctrlOpOf(key({ key: 'Backspace' }))).toBe('deleteCol');
    expect(ctrlOpOf(key({ key: 'Delete' }))).toBe('deleteRow');
  });

  it('Ctrl を押していなければ対象外', () => {
    expect(ctrlOpOf({ ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, code: 'Backspace' })).toBeUndefined();
  });

  it('Alt / Meta が混ざれば対象外（Ctrl+Alt+T は表を開く＝別担当）', () => {
    expect(ctrlOpOf(key({ altKey: true, code: 'KeyT', key: 't' }))).toBeUndefined();
    expect(ctrlOpOf(key({ altKey: true, code: 'KeyL', key: 'l' }))).toBeUndefined();
    expect(ctrlOpOf(key({ metaKey: true, code: 'KeyD', key: 'd' }))).toBeUndefined();
    expect(ctrlOpOf(key({ shiftKey: true, altKey: true, code: 'KeyC', key: 'C' }))).toBeUndefined();
  });

  it('担当外のキーは undefined（Ctrl+Z / Ctrl+S 等は contributes.keybindings の領分）', () => {
    for (const code of ['KeyZ', 'KeyY', 'KeyS', 'KeyC', 'KeyV', 'Enter', 'Tab', 'Escape']) {
      expect(ctrlOpOf(key({ code, key: code.replace('Key', '').toLowerCase() })), code).toBeUndefined();
    }
  });

  it('code と key の両方が無くても落ちない', () => {
    expect(ctrlOpOf(key({}))).toBeUndefined();
  });
});

describe('plainOpOf（配置の切り替え F2 / F3 / F4）', () => {
  it('[CURRENT-KEYS] 物理キー（code）で F2 = 左寄せ / F3 = 中央 / F4 = 右寄せ', () => {
    expect(plainOpOf(plain({ code: 'F2', key: 'F2' }))).toBe('alignLeft');
    expect(plainOpOf(plain({ code: 'F3', key: 'F3' }))).toBe('alignCenter');
    expect(plainOpOf(plain({ code: 'F4', key: 'F4' }))).toBe('alignRight');
  });

  it('code が取れなければ key で拾い、IME で key が化けても code で拾える', () => {
    expect(plainOpOf(plain({ key: 'F2' }))).toBe('alignLeft');
    expect(plainOpOf(plain({ key: 'f4' }))).toBe('alignRight');
    expect(plainOpOf(plain({ code: 'F3', key: 'Process' }))).toBe('alignCenter');
  });

  it('修飾キーがどれか 1 つでも押されていれば対象外（Ctrl+F2 / Shift+F3 / Alt+F4）', () => {
    expect(plainOpOf(plain({ ctrlKey: true, code: 'F2', key: 'F2' }))).toBeUndefined();
    expect(plainOpOf(plain({ shiftKey: true, code: 'F3', key: 'F3' }))).toBeUndefined();
    expect(plainOpOf(plain({ altKey: true, code: 'F4', key: 'F4' }))).toBeUndefined();
    expect(plainOpOf(plain({ metaKey: true, code: 'F2', key: 'F2' }))).toBeUndefined();
  });

  it('他のファンクションキー・印字キー・矢印は対象外（F1 / F5 は VS Code の Webview 前処理が奪う）', () => {
    for (const code of ['F1', 'F5', 'F6', 'F7', 'F10', 'F12', 'KeyA', 'ArrowRight', 'Enter', 'Delete']) {
      expect(plainOpOf(plain({ code, key: code })), code).toBeUndefined();
    }
    expect(plainOpOf(plain({}))).toBeUndefined();
  });
});

describe('zoomOpOf（一時的な拡大 / 縮小 Ctrl+= / Ctrl+- / Ctrl+0）', () => {
  it('[CURRENT-KEYS] 物理キー（code）で Equal / NumpadAdd = 拡大・Minus / NumpadSubtract = 縮小・Digit0 / Numpad0 = 100%', () => {
    expect(zoomOpOf(key({ code: 'Equal', key: '=' }))).toBe('zoomIn');
    expect(zoomOpOf(key({ code: 'NumpadAdd', key: '+' }))).toBe('zoomIn');
    expect(zoomOpOf(key({ code: 'Minus', key: '-' }))).toBe('zoomOut');
    expect(zoomOpOf(key({ code: 'NumpadSubtract', key: '-' }))).toBe('zoomOut');
    expect(zoomOpOf(key({ code: 'Digit0', key: '0' }))).toBe('zoomReset');
    expect(zoomOpOf(key({ code: 'Numpad0', key: '0' }))).toBe('zoomReset');
  });

  it('Shift 併用でも同じ（US 配列の + は Shift+=・Ctrl+Shift+0 も 100%）', () => {
    expect(zoomOpOf(key({ shiftKey: true, code: 'Equal', key: '+' }))).toBe('zoomIn');
    expect(zoomOpOf(key({ shiftKey: true, code: 'Minus', key: '_' }))).toBe('zoomOut');
    expect(zoomOpOf(key({ shiftKey: true, code: 'Digit0', key: ')' }))).toBe('zoomReset');
  });

  it('[受入基準] JIS 配列の +（Shift+;）は code の表に無く、key の保険で拾う（Ctrl+; 単独は奪わない）', () => {
    expect(zoomOpOf(key({ shiftKey: true, code: 'Semicolon', key: '+' }))).toBe('zoomIn');
    expect(zoomOpOf(key({ code: 'Semicolon', key: ';' }))).toBeUndefined();
    // IME で key が化けても code で拾える
    expect(zoomOpOf(key({ code: 'Minus', key: 'Process' }))).toBe('zoomOut');
    // code が無いときは key だけ（= / + / - / _ / 0）
    expect(zoomOpOf(key({ key: '=' }))).toBe('zoomIn');
    expect(zoomOpOf(key({ key: '_' }))).toBe('zoomOut');
    expect(zoomOpOf(key({ key: '0' }))).toBe('zoomReset');
  });

  it('Ctrl が無い / Alt / Meta が混ざれば対象外', () => {
    expect(zoomOpOf(plain({ code: 'Equal', key: '=' }))).toBeUndefined();
    expect(zoomOpOf(key({ altKey: true, code: 'Equal', key: '=' }))).toBeUndefined();
    expect(zoomOpOf(key({ metaKey: true, code: 'Minus', key: '-' }))).toBeUndefined();
  });

  it('[受入基準] Ctrl+Shift+S（書き戻して閉じる）は ctrlOpOf / zoomOpOf とも undefined（keybindings へ転送される）', () => {
    const e = key({ shiftKey: true, code: 'KeyS', key: 'S' });
    expect(ctrlOpOf(e)).toBeUndefined();
    expect(zoomOpOf(e)).toBeUndefined();
    // Ctrl+S（書き戻す）も同じ
    expect(zoomOpOf(key({ code: 'KeyS', key: 's' }))).toBeUndefined();
    // 構造操作のキーは zoomOpOf では拾わない（ctrlOpOf が先に受ける）
    for (const code of ['KeyL', 'KeyU', 'KeyD', 'KeyM', 'KeyA', 'Backspace', 'Delete']) {
      expect(zoomOpOf(key({ code, key: code })), code).toBeUndefined();
    }
    expect(zoomOpOf(key({}))).toBeUndefined();
  });
});

describe('inputTypeOpOf（keydown の保険・beforeinput から拾う）', () => {
  it('[REGRESSION] 単語削除の編集操作を行 / 列の削除として拾う（IME で keydown が届かない経路）', () => {
    expect(inputTypeOpOf('deleteWordBackward')).toBe('deleteCol');
    expect(inputTypeOpOf('deleteWordForward')).toBe('deleteRow');
  });

  it('通常の入力・1 文字削除は対象外（表の構造を勝手に変えない）', () => {
    for (const t of [
      'insertText',
      'insertCompositionText',
      'deleteContentBackward',
      'deleteContentForward',
      'insertLineBreak',
      'historyUndo',
      undefined,
    ]) {
      expect(inputTypeOpOf(t), String(t)).toBeUndefined();
    }
  });
});

import { describe, expect, it } from 'vitest';
import { execAction } from '../../../src/presentation/webview/hostMessages';

const selecting = { editing: false, composing: false };
const editing = { editing: true, composing: false };
const composing = { editing: true, composing: true };

describe('execAction（コマンドパレットなどからの依頼）', () => {
  it('取り消しとやり直しは、編集中なら入力欄の中の文字に、選択中なら host の編集セッションに効かせる', () => {
    expect(execAction('undo', editing)).toEqual({ kind: 'inputUndo' });
    expect(execAction('redo', editing)).toEqual({ kind: 'inputRedo' });
    expect(execAction('undo', selecting)).toEqual({ kind: 'hostUndo' });
    expect(execAction('redo', selecting)).toEqual({ kind: 'hostRedo' });
  });

  it('書き戻しは、編集中なら確定してから頼む（閉じるかどうかは依頼のとおり）', () => {
    expect(execAction('apply', editing)).toEqual({ kind: 'save', close: false, commitFirst: true });
    expect(execAction('applyClose', editing)).toEqual({ kind: 'save', close: true, commitFirst: true });
    expect(execAction('apply', selecting)).toEqual({ kind: 'save', close: false, commitFirst: false });
    expect(execAction('applyClose', selecting)).toEqual({ kind: 'save', close: true, commitFirst: false });
  });

  it('ビューが非アクティブになったら、編集中なら確定する', () => {
    expect(execAction('endEdit', editing)).toEqual({ kind: 'commitEdit' });
  });

  it('ビューが非アクティブになっても、日本語入力の変換中は確定しない（変換候補の窓へ移った瞬間に来ることがある）', () => {
    expect(execAction('endEdit', composing)).toEqual({ kind: 'none' });
  });

  it('ビューが非アクティブになっても、選択中なら何もしない', () => {
    expect(execAction('endEdit', selecting)).toEqual({ kind: 'none' });
  });

  it('パレットからの列の範囲と全列は、選択中だけ効き、編集中は何もしない', () => {
    expect(execAction('toggleRange', selecting)).toEqual({ kind: 'toggleSelection' });
    expect(execAction('selectAll', selecting)).toEqual({ kind: 'selectAllColumns' });
    expect(execAction('toggleRange', editing)).toEqual({ kind: 'none' });
    expect(execAction('selectAll', editing)).toEqual({ kind: 'none' });
  });

  it('拡大・縮小・100% と列の幅の操作は、編集中でも効く（表に触れない）', () => {
    expect(execAction('zoomIn', editing)).toEqual({ kind: 'zoom', direction: 1 });
    expect(execAction('zoomOut', selecting)).toEqual({ kind: 'zoom', direction: -1 });
    expect(execAction('zoomReset', editing)).toEqual({ kind: 'zoom', direction: 0 });
    expect(execAction('fitColumn', editing)).toEqual({ kind: 'fitColumn' });
    expect(execAction('resetColumnWidths', selecting)).toEqual({ kind: 'resetColumnWidths' });
  });
});

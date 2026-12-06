import { byId, cellEl, input, type Context } from './dom';

/**
 * セルの入力欄（#ted-input）の位置・高さ・フォーカス。
 * カーソルや編集の状態は読むだけで、変えない（cursor.ts と cellEditor.ts を呼ばない）。
 */

/** 入力欄を現在セルへ重ねる（選択中は不可視のまま。IME の候補窓がセルの位置に出る） */
export function positionInput(ctx: Context): void {
  const el = cellEl(ctx.state.cursor);
  const box = input();
  const stage = byId('ted-stage');
  if (!el || !box || !stage) return;
  const a = el.getBoundingClientRect();
  const b = stage.getBoundingClientRect();
  box.style.left = `${a.left - b.left}px`;
  box.style.top = `${a.top - b.top}px`;
  box.style.width = `${a.width}px`;
  if (!ctx.state.editing) box.style.height = `${a.height}px`;
}

/** 編集中の入力欄の高さを、中身に合わせて伸ばす（セルの高さより低くはしない） */
export function autoGrow(ctx: Context): void {
  const box = input();
  const el = cellEl(ctx.state.cursor);
  if (!box) return;
  const min = el === null ? 0 : el.getBoundingClientRect().height;
  box.style.height = 'auto';
  box.style.height = `${Math.max(box.scrollHeight, min)}px`;
}

export function focusInput(): void {
  input()?.focus({ preventScroll: true });
}

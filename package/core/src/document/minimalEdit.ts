/**
 * 最小差分置換（書き戻しパイプライン）。
 * 表の全文を置換すると並置したテキストエディタ側のカーソル・選択が書き戻しのたび先頭へ飛ぶため、
 * 共通 prefix / suffix を除いた 1 範囲だけを置換する。
 */

export interface MinimalEdit {
  /** 置換開始オフセット（UTF-16 コード単位。VS Code の positionAt と同じ座標系） */
  start: number;
  /** 置換終了オフセット（旧テキスト上・排他的） */
  end: number;
  /** 置換後テキスト */
  text: string;
}

/** 旧→新テキストの最小 1 範囲置換を返す。等価なら null */
export function computeMinimalEdit(oldText: string, newText: string): MinimalEdit | null {
  if (oldText === newText) return null;
  const maxPrefix = Math.min(oldText.length, newText.length);
  let prefix = 0;
  while (prefix < maxPrefix && oldText.charCodeAt(prefix) === newText.charCodeAt(prefix)) {
    prefix++;
  }
  let oldEnd = oldText.length;
  let newEnd = newText.length;
  while (
    oldEnd > prefix &&
    newEnd > prefix &&
    oldText.charCodeAt(oldEnd - 1) === newText.charCodeAt(newEnd - 1)
  ) {
    oldEnd--;
    newEnd--;
  }
  return { start: prefix, end: oldEnd, text: newText.slice(prefix, newEnd) };
}

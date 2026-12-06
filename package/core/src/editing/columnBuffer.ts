import type { ColumnData } from '../table/columnData';

/**
 * 列バッファ（列のコピーと切り取りで入れ、列の貼り付けで使う列の並び）。
 * 空は「コピーした列が無い」。持つのはアプリケーションで、編集セッションは引数で受けて、新しい列バッファを結果で返す。
 */
export type ColumnBuffer = readonly ColumnData[];

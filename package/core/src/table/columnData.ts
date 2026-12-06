import type { Alignment } from './alignment';

/** 列 1 本分のデータ（セルの並びと配置）。列のコピーと貼り付けで運ぶ */
export interface ColumnData {
  /** 行数と同じ長さ（cells[0] が見出し行の値） */
  readonly cells: readonly string[];
  readonly alignment: Alignment;
}

import { inspect, Table, type Alignment, type RejectionCode } from '@ted/core';
import { describe, expect, it } from 'vitest';
import type { ApplicationMessageId } from '../../../src/application/notification';
import {
  CODE_LENS_TOOLTIP,
  codeLensTitle,
  issueText,
  messageText,
  rejectionText,
  UNSAVED_CHOICE_LABEL,
} from '../../../src/presentation/host/messages';

describe('rejectionText（拒否の理由のコード → 状態バーの文言）', () => {
  // 文言は、理由のコードに置き換える前に core が投げていた文と 1 文字も変えない（「ヘッダ行」を「見出し行」に直したものを除く）。
  // columnSelectionActive と columnBufferEmpty は、editor の sessionOps.ts が出していた文と 1 文字も変えない
  it.each([
    ['headerRowNotDeletable', {}, '見出し行（1 行目）は削除できません'],
    ['lastColumnNotDeletable', {}, '最後の列は削除できません'],
    [
      'rowCountMismatch',
      { sourceRows: 2, tableRows: 3 },
      '行数が違う表からの貼り付けはできません（コピー元 2 行 / この表 3 行）',
    ],
    ['pasteTooLarge', { maxRows: 1000, maxColumns: 100 }, '大きすぎて貼り付けられません（1000 行 × 100 列まで）'],
    ['noSuchColumn', {}, 'その列はありません'],
    ['noSuchRow', {}, 'その行はありません'],
    ['invalidTable', {}, '表の形が正しくありません'],
    ['columnSelectionActive', {}, '列の範囲指定中は貼り付けできません（ESC で解除）'],
    ['columnBufferEmpty', {}, '先に Ctrl+Shift+C で列をコピーしてから実行します'],
  ] as const)('%s は、決まった文言になる', (reason, params, text) => {
    expect(rejectionText({ reason, params })).toBe(text);
  });

  it('9 つの理由のコードすべてに文言がある', () => {
    // 型で、RejectionCode のすべてを鍵に持つことを強いる
    const all: Readonly<Record<RejectionCode, true>> = {
      headerRowNotDeletable: true,
      lastColumnNotDeletable: true,
      rowCountMismatch: true,
      pasteTooLarge: true,
      noSuchColumn: true,
      noSuchRow: true,
      invalidTable: true,
      columnSelectionActive: true,
      columnBufferEmpty: true,
    };
    const reasons = Object.keys(all) as RejectionCode[];
    expect(reasons.length).toBe(9);
    for (const reason of reasons) {
      expect(rejectionText({ reason, params: {} }).length, reason).toBeGreaterThan(0);
    }
  });

  it('文言に埋める値が無いときは ? で埋める', () => {
    expect(rejectionText({ reason: 'rowCountMismatch', params: {} })).toBe(
      '行数が違う表からの貼り付けはできません（コピー元 ? 行 / この表 ? 行）'
    );
  });
});

describe('messageText（手順の結果の通知 → 状態バーの文言）', () => {
  // 文言は、editor の sessionOps.ts が出していた文と 1 文字も変えない
  it.each([
    ['columnsCopied', { count: 2 }, '列を 2 列コピーしました'],
    ['columnsPasted', { count: 1 }, '列を 1 列貼り付けました'],
    ['columnsCut', { count: 1 }, '列を 1 列切り取りました（Ctrl+Shift+V で貼り付け・Ctrl+Z で戻せます）'],
    ['columnsCleared', { count: 3 }, '列を 3 列空にしました（Ctrl+Z で戻せます）'],
    ['allCellsCleared', {}, 'すべてのセルが空です（1 セル以上に値を入れないと書き戻せません）'],
    ['nothingToUndo', {}, 'これ以上戻せません'],
    ['nothingToRedo', {}, 'やり直せる操作はありません'],
    ['nothingToPaste', {}, '貼り付けるものがありません'],
    ['blockPasted', { height: 2, width: 2 }, '2 行 × 2 列を貼り付けました（Ctrl+Z で戻せます）'],
    ['blockPasted', { height: 1, width: 2, source: 'html' }, '1 行 × 2 列を貼り付けました（HTML 形式・Ctrl+Z で戻せます）'],
    [
      'blockPastedAndGrown',
      { height: 2, width: 2, rows: 4, columns: 4 },
      '2 行 × 2 列を貼り付けました（表は 4 行 × 4 列になりました）',
    ],
    [
      'blockPastedAndGrown',
      { height: 2, width: 2, rows: 4, columns: 4, source: 'html' },
      '2 行 × 2 列を貼り付けました（HTML 形式・表は 4 行 × 4 列になりました）',
    ],
  ] as const satisfies readonly (readonly [ApplicationMessageId, Record<string, string | number>, string])[])(
    '%s は、決まった文言になる',
    (id, params, text) => {
      expect(messageText({ id, params })).toBe(text);
    }
  );

  it('値を渡さない ID は、値を省いて呼べる', () => {
    expect(messageText({ id: 'nothingToPaste' })).toBe('貼り付けるものがありません');
  });
});

describe('messageText（extension.ts から移した通知 → 文言）', () => {
  // 文言は、extension.ts に直接書いていた文と 1 文字も変えない（拡張の名前の接頭辞 ted: は、表示するアダプタが付ける）
  it.each([
    ['notMarkdown', {}, 'Markdown ファイルで実行してください'],
    ['documentNotOpen', {}, '対象の Markdown ファイルを開いてから実行してください'],
    ['unsupportedTable', {}, 'この表はビューで編集できません（コードブロック・引用・リストの中の表は対象外です）'],
    ['cellCopied', {}, 'セルの値をコピーしました'],
    ['columnsCopiedToClipboard', { count: 3 }, '3 列をコピーしました（Excel へ貼り付けられます）'],
    ['busyEditing', {}, 'セルの編集中は実行できません（Enter で確定してから）'],
    ['hasErrors', { count: 2 }, 'エラーがあるため書き戻せません（2 件。Ctrl+Shift+M）'],
    ['documentUnreadable', {}, '元の Markdown ファイルを開けません'],
    [
      'originNotFound',
      {},
      '元の表が見つかりません（テキスト側で表が書き換えられたか削除されました）。このビューは閉じて開き直してください（閉じるときは「破棄」）',
    ],
    ['writeBackFailed', {}, '書き戻しに失敗しました'],
    ['noChange', {}, '変更はありません（Markdown はそのままです）'],
    ['writtenBack', {}, '書き戻しました'],
    ['unsavedChanges', {}, '表の変更を Markdown へ書き戻していません'],
  ] as const satisfies readonly (readonly [ApplicationMessageId, Record<string, string | number>, string])[])(
    '%s は、決まった文言になる',
    (id, params, text) => {
      expect(messageText({ id, params })).toBe(text);
    }
  );

  it('拒否の理由のコードは、rejectionText と同じ文になる', () => {
    expect(messageText({ id: 'rowCountMismatch', params: { sourceRows: 2, tableRows: 3 } })).toBe(
      rejectionText({ reason: 'rowCountMismatch', params: { sourceRows: 2, tableRows: 3 } })
    );
  });

  it('確認のボタンは、書き戻す・破棄・ビューに戻るの文になる', () => {
    expect(UNSAVED_CHOICE_LABEL).toEqual({ writeBack: '書き戻す', discard: '破棄', return: 'ビューに戻る' });
  });

  it('CodeLens の文は、作業前の tableCodeLensProvider.ts（87aa27d）の文と 1 文字も違わない', () => {
    expect(codeLensTitle(false)).toBe('$(edit) Edit Table');
    expect(codeLensTitle(true)).toBe('$(edit) Edit Table（開いています）');
    expect(CODE_LENS_TOOLTIP).toBe('この表を ted の格子ビューで開く（列 A, B, C… / 行 1, 2, 3… の格子で編集）');
  });
});

describe('issueText（検査の指摘 → 問題パネルとセルの title の文言）', () => {
  /** 表を検査し、規則 rule の指摘の文言を、出た順に並べる */
  function texts(rows: string[][], alignments: Alignment[], rule: string): string[] {
    return inspect(Table.create(rows, alignments)).filter((i) => i.rule === rule).map(issueText);
  }

  // 文言は、規則の ID と値に置き換える前に core が返していた文と 1 文字も変えない（TED002・TED004 の「ヘッダ」を「見出し」に直したものを除く）
  it('TED001: 表が空', () => {
    expect(texts([['']], ['none'], 'TED001')).toEqual(['表が空です（1 セル以上に値を入れてください）']);
  });

  it('TED002: 見出し行が全て空', () => {
    expect(texts([['', ''], ['a', 'b']], ['none', 'none'], 'TED002')).toEqual(['見出し行（1 行目）が全て空です']);
  });

  it('TED003: 全て空の行と、全て空の列', () => {
    expect(texts([['h1', ''], ['', ''], ['a', '']], ['none', 'none'], 'TED003')).toEqual([
      '2 行目が全て空です',
      '列 B が全て空です',
    ]);
  });

  it('TED004: 見出しの重複', () => {
    expect(texts([['項目', 'x', '項目'], ['a', 'b', 'c']], ['none', 'none', 'none'], 'TED004')).toEqual([
      '見出し「項目」が重複しています（セル A1, C1）',
    ]);
  });

  it('TED005: 制御文字', () => {
    const bel = String.fromCharCode(7); // 生の制御文字をソースに書かないため組み立てる
    expect(texts([['h', 'x'], ['a', 'b' + bel]], ['none', 'none'], 'TED005')).toEqual([
      'セル B2 に制御文字が含まれます（Markdown の行構造を壊します）',
    ]);
  });

  it('TED006: 文字として書かれた <br>', () => {
    expect(texts([['h'], ['a<br>b']], ['none'], 'TED006')).toEqual(['セル A2 の <br> は改行として保存されます']);
  });
});

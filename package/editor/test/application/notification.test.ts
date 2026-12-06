import { TableError } from '@ted/core';
import { describe, expect, it } from 'vitest';
import { messageOfError } from '../../src/application/notification';
import { messageText } from '../../src/presentation/host/messages';

// 操作の途中で受けた例外を、通知にする。
// 期待の文は、messages.ts の errorText（③-1 で消した）のテストと 1 文字も変えない
describe('messageOfError（操作の途中で受けた例外 → 通知）', () => {
  it('TableError は、理由のコードと値の通知にする', () => {
    expect(messageOfError(new TableError('noSuchRow'))).toEqual({ id: 'noSuchRow', params: {} });
    expect(messageText(messageOfError(new TableError('noSuchRow')))).toBe('その行はありません');
  });

  it('TableError でない Error は、message をそのまま出す', () => {
    expect(messageText(messageOfError(new Error('想定外')))).toBe('想定外');
  });

  it('Error でない値は、文字列にする', () => {
    expect(messageText(messageOfError(42))).toBe('42');
  });
});

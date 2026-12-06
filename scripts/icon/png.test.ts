import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { drawIcon, SIZE } from './make-icon.mjs';
import { crc32, encodePng } from './png.mjs';

describe('crc32', () => {
  it('標準の検査値（"123456789" → 0xCBF43926）', () => {
    expect(crc32(Buffer.from('123456789', 'ascii'))).toBe(0xcbf43926);
  });

  it('空のバイト列は 0', () => {
    expect(crc32(Buffer.alloc(0))).toBe(0);
  });
});

describe('encodePng', () => {
  // 2 x 2 の画素：赤、緑 / 青、透明
  const rgba = Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0]);
  const png = encodePng(2, 2, rgba);

  it('PNG の署名で始まり、IHDR の幅・高さ・ビットの深さ・色の型が合う', () => {
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(2);
    expect(png.readUInt32BE(20)).toBe(2);
    expect(png[24]).toBe(8);
    expect(png[25]).toBe(6);
  });

  it('チャンクの検査値が、種類と中身の CRC-32 に合う', () => {
    expect(png.readUInt32BE(29)).toBe(crc32(png.subarray(12, 29)));
  });

  it('IDAT を戻すと、各行がフィルタ 0 と元の画素になる', () => {
    const idatLength = png.readUInt32BE(33);
    expect(png.subarray(37, 41).toString('ascii')).toBe('IDAT');
    const raw = inflateSync(png.subarray(41, 41 + idatLength));
    expect([...raw]).toEqual([0, ...rgba.subarray(0, 8), 0, ...rgba.subarray(8, 16)]);
  });

  it('IEND で終わる', () => {
    expect(png.subarray(png.length - 8, png.length - 4).toString('ascii')).toBe('IEND');
  });

  it('画素の数が幅と高さに合わないときは、エラーにする', () => {
    expect(() => encodePng(2, 2, Buffer.alloc(15))).toThrow('画素の数');
  });
});

describe('drawIcon', () => {
  const pixels = drawIcon();
  const alphaAt = (x: number, y: number) => pixels[(y * SIZE + x) * 4 + 3];

  it('128 x 128 の RGBA', () => {
    expect(SIZE).toBe(128);
    expect(pixels.length).toBe(SIZE * SIZE * 4);
  });

  it('2 回描いて、同じ中身になる', () => {
    expect(drawIcon().equals(pixels)).toBe(true);
  });

  it('四隅は透明（角の丸い地の外）', () => {
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(SIZE - 1, 0)).toBe(0);
    expect(alphaAt(0, SIZE - 1)).toBe(0);
    expect(alphaAt(SIZE - 1, SIZE - 1)).toBe(0);
  });

  it('中央は不透明', () => {
    expect(alphaAt(SIZE / 2, SIZE / 2)).toBe(255);
  });
});

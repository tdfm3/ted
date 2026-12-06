// 拡張のアイコン（package/editor/images/icon.png）を描く。図柄は、顔のある表（擬人化した表）。
//   npm run icon
// 同じスクリプトなら、同じバイト列になる。依存は Node の標準だけ。
// 図柄の関数は png.test.ts で検査する。

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encodePng } from './png.mjs';

export const SIZE = 128;
const SAMPLES = 4; // 1 画素を 4 x 4 で標本化して平均し、縁をなめらかにする

// 色（R, G, B, A）
const BACKGROUND = [47, 111, 214, 255]; // 地：濃い青
const WHITE = [255, 255, 255, 255]; // 表の体と、目の光
const HEADER = [191, 215, 255, 255]; // 見出し行 = 前髪：淡い青
const LINE = [213, 222, 234, 255]; // 罫線：淡い灰色
const INK = [30, 42, 68, 255]; // 目と口：紺
const CHEEK = [255, 157, 176, 180]; // ほっぺ：半透明の桃色

// 図形（128 x 128 の座標で、点が内側かを返す関数）
const roundRect = (x0, y0, x1, y1, r) => (x, y) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) {
    return false;
  }
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const rect = (x0, y0, x1, y1) => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const ellipse = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const and = (a, b) => (x, y) => a(x, y) && b(x, y);
const or = (...shapes) => (x, y) => shapes.some((f) => f(x, y));
// 中心より下の半分の弧（にっこりの口）
const smile = (cx, cy, r, t) => (x, y) => {
  const d = Math.hypot(x - cx, y - cy);
  return y >= cy && d >= r - t / 2 && d <= r + t / 2;
};

const body = roundRect(20, 26, 108, 104, 10);

// 下から順に塗る
const LAYERS = [
  [roundRect(4, 4, 124, 124, 22), BACKGROUND],
  [body, WHITE],
  // 罫線（3 列 x 4 行）
  [and(body, or(rect(48.3, 26, 50.3, 104), rect(77.6, 26, 79.6, 104), rect(20, 63, 108, 65), rect(20, 83, 108, 85))), LINE],
  // 見出し行 = 前髪（下の縁を 4 つの半楕円で波形に）
  [and(body, or(rect(20, 26, 108, 42), ellipse(31, 42, 11, 8), ellipse(53, 42, 11, 8), ellipse(75, 42, 11, 8), ellipse(97, 42, 11, 8))), HEADER],
  // 目と、目の光
  [ellipse(45, 62, 6.5, 8.5), INK],
  [ellipse(83, 62, 6.5, 8.5), INK],
  [ellipse(47, 58.5, 2.3, 2.3), WHITE],
  [ellipse(85, 58.5, 2.3, 2.3), WHITE],
  // ほっぺ
  [ellipse(33, 77, 7, 4), CHEEK],
  [ellipse(95, 77, 7, 4), CHEEK],
  // 口
  [smile(64, 72, 9, 3.2), INK],
];

/**
 * アイコンの画素（RGBA、SIZE x SIZE）を描く。
 * @returns {Buffer}
 */
export function drawIcon() {
  const out = Buffer.alloc(SIZE * SIZE * 4);
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = px + (sx + 0.5) / SAMPLES;
          const y = py + (sy + 0.5) / SAMPLES;
          // 乗算済みの色で重ねる
          let cr = 0;
          let cg = 0;
          let cb = 0;
          let ca = 0;
          for (const [inside, color] of LAYERS) {
            if (!inside(x, y)) {
              continue;
            }
            const alpha = color[3] / 255;
            cr = color[0] * alpha + cr * (1 - alpha);
            cg = color[1] * alpha + cg * (1 - alpha);
            cb = color[2] * alpha + cb * (1 - alpha);
            ca = alpha + ca * (1 - alpha);
          }
          r += cr;
          g += cg;
          b += cb;
          a += ca;
        }
      }
      const n = SAMPLES * SAMPLES;
      const i = (py * SIZE + px) * 4;
      const alpha = a / n;
      out[i] = alpha ? Math.round(r / n / alpha) : 0;
      out[i + 1] = alpha ? Math.round(g / n / alpha) : 0;
      out[i + 2] = alpha ? Math.round(b / n / alpha) : 0;
      out[i + 3] = Math.round(alpha * 255);
    }
  }
  return out;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const dest = join(root, 'package', 'editor', 'images', 'icon.png');
  writeFileSync(dest, encodePng(SIZE, SIZE, drawIcon()));
  console.log(`[icon] ${dest} に書いた`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}

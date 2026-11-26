/** 程序生成种子 PNG（不引外部素材，R17）：RGBA 8bit，无依赖，只用内置 zlib。 */

import { deflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

export type PngPixel = readonly [number, number, number, number];

/** 用逐像素回调生成 PNG。坐标原点在左上角。 */
export function encodePng(
  width: number,
  height: number,
  pixel: (x: number, y: number) => PngPixel,
): Buffer {
  const rowLength = width * 4 + 1;
  const raw = Buffer.alloc(rowLength * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLength;
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixel(x, y);
      const offset = rowStart + 1 + x * 4;
      raw[offset] = r & 0xff;
      raw[offset + 1] = g & 0xff;
      raw[offset + 2] = b & 0xff;
      raw[offset + 3] = a & 0xff;
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // color type RGBA
  header[10] = 0; // compression
  header[11] = 0; // filter
  header[12] = 0; // interlace

  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 种子图 A：竖幅「立绘占位」，米白底 + 深色衣形 + 红色腰带。 */
export function createSeedImageA(width = 320, height = 400): Buffer {
  return encodePng(width, height, (x, y) => {
    const nx = x / width;
    // 纸面底
    let color: PngPixel = [244, 241, 233, 255];
    // 边框
    if (x < 6 || y < 6 || x >= width - 6 || y >= height - 6) color = [210, 202, 188, 255];
    // 衣形（梯形）
    const robeTop = height * 0.22;
    const robeBottom = height * 0.92;
    if (y > robeTop && y < robeBottom) {
      const t = (y - robeTop) / (robeBottom - robeTop);
      const halfWidth = width * (0.16 + t * 0.16);
      if (Math.abs(x - width / 2) < halfWidth) color = [46, 54, 76, 255];
    }
    // 腰带
    if (y > height * 0.5 && y < height * 0.58 && nx > 0.24 && nx < 0.76) {
      color = [178, 74, 62, 255];
    }
    // 领口
    if (y > robeTop && y < robeTop + height * 0.14) {
      if (Math.abs(x - width / 2) < width * 0.05 && y < robeTop + height * 0.1) {
        color = [236, 232, 220, 255];
      }
    }
    return color;
  });
}

/** 种子图 B：横幅「背面参考」，斜纹底 + 一块浅色下摆。 */
export function createSeedImageB(width = 360, height = 240): Buffer {
  return encodePng(width, height, (x, y) => {
    const stripe = Math.floor((x + y) / 28) % 2 === 0;
    let color: PngPixel = stripe ? [226, 220, 208, 255] : [214, 207, 194, 255];
    if (x < 5 || y < 5 || x >= width - 5 || y >= height - 5) color = [188, 180, 166, 255];
    // 中间深色衣块
    if (x > width * 0.32 && x < width * 0.68 && y > height * 0.16 && y < height * 0.88) {
      color = [52, 60, 82, 255];
    }
    // 下摆浅色
    if (y > height * 0.72 && y < height * 0.84 && x > width * 0.36 && x < width * 0.64) {
      color = [232, 227, 214, 255];
    }
    return color;
  });
}

export const seedImagePixelSize = {
  a: { width: 320, height: 400 },
  b: { width: 360, height: 240 },
} as const;

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists } from './atomic';
import { ThumbnailStore } from './thumbnails';

let root: string;
let store: ThumbnailStore;
let imagesDir: string;
let calls: string[];

beforeEach(async () => {
  root = await createTempRoot('qws-thumbs-');
  imagesDir = path.join(root, '词条', '图片');
  await mkdir(imagesDir, { recursive: true });
  calls = [];
  store = new ThumbnailStore(root, async (imagePath) => {
    calls.push(imagePath);
    return Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x01]);
  });
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('缩略图缓存（08 §3.4、AC7）', () => {
  it('首次生成、二次命中缓存；缓存删除后可重建', async () => {
    const original = path.join(imagesDir, '图.png');
    await writeFile(original, 'original-image-bytes', 'utf8');

    const first = await store.ensure('图.png');
    expect(first).toBe(path.join(imagesDir, '缩略图', '图.png.jpg'));
    expect(calls).toEqual([original]);
    const bytes = await readFile(first as string);
    expect(bytes).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x01]));

    const second = await store.ensure('图.png');
    expect(second).toBe(first);
    expect(calls).toHaveLength(1);

    await store.remove('图.png');
    expect(await fileExists(first as string)).toBe(false);
    const rebuilt = await store.ensure('图.png');
    expect(rebuilt).toBe(first);
    expect(calls).toHaveLength(2);
  });

  it('缓存为空文件时重新生成', async () => {
    await writeFile(path.join(imagesDir, '空缓存.png'), 'x', 'utf8');
    const thumbDir = path.join(imagesDir, '缩略图');
    await mkdir(thumbDir, { recursive: true });
    await writeFile(path.join(thumbDir, '空缓存.png.jpg'), '', 'utf8');

    const result = await store.ensure('空缓存.png');
    expect(result).toBeTruthy();
    expect((await stat(result as string)).size).toBeGreaterThan(0);
    expect(calls).toHaveLength(1);
  });

  it('原图缺失 / 编码失败返回 null，不生成缓存', async () => {
    expect(await store.ensure('不存在.png')).toBeNull();
    expect(calls).toHaveLength(0);

    await writeFile(path.join(imagesDir, '坏图.png'), 'not-an-image', 'utf8');
    const failing = new ThumbnailStore(root, async () => null);
    expect(await failing.ensure('坏图.png')).toBeNull();
    expect(await fileExists(path.join(imagesDir, '缩略图', '坏图.png.jpg'))).toBe(false);
  });

  it('并发生成限制为 2', async () => {
    let active = 0;
    let maxActive = 0;
    const slow = new ThumbnailStore(root, async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      return Buffer.from([0xff, 0xd8]);
    });
    for (let index = 0; index < 6; index += 1) {
      await writeFile(path.join(imagesDir, `并发-${index}.png`), 'x', 'utf8');
    }
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) => slow.ensure(`并发-${index}.png`)),
    );
    expect(results.every(Boolean)).toBe(true);
    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it('thumbnailPath 拒绝不安全文件名', () => {
    expect(store.thumbnailPath('../evil.png')).toBeNull();
    expect(store.thumbnailPath('.hidden.png')).toBeNull();
    expect(store.thumbnailPath('正常.png')).toBe(
      path.join(imagesDir, '缩略图', '正常.png.jpg'),
    );
  });
});

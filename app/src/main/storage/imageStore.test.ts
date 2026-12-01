import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FILE_TERM_IMAGE_NAMES } from '../../shared/constants';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists } from './atomic';
import { CharacterRepository } from './characterRepo';
import { ensureDataRoot } from './dataRoot';
import { ImageStore } from './imageStore';

let root: string;
let characters: CharacterRepository;
let images: ImageStore;

beforeEach(async () => {
  root = await createTempRoot('qws-image-');
  await ensureDataRoot(root);
  characters = new CharacterRepository(root);
  images = new ImageStore(root, characters);
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function characterId(): Promise<string> {
  const bundle = await characters.create({ name: '图片角色' });
  return bundle.meta.id;
}

async function characterImagesDir(id: string): Promise<string> {
  const folder = (await characters.findFolder(id)) as string;
  return path.join(root, '收藏品', folder, '图片');
}

describe('图片入库（R8）', () => {
  it('文件名 = 清洗原名 + 内容哈希前 8 位，URL 可生成', async () => {
    const id = await characterId();
    const imported = await images.importBytes(
      { kind: 'character', characterId: id },
      {
        originalName: '领口局部/正面.png',
        bytes: new Uint8Array([1, 2, 3, 4, 5]),
        pixelWidth: 100,
        pixelHeight: 200.4,
      },
    );

    expect(imported.fileName).toMatch(/^正面-[0-9a-f]{8}\.png$/);
    expect(imported.pixelWidth).toBe(100);
    expect(imported.pixelHeight).toBe(200);
    expect(imported.byteSize).toBe(5);
    expect(imported.oversize).toBe(false);
    expect(imported.url).toBe(`qws://character/${id}/${encodeURIComponent(imported.fileName)}`);
    expect(await readdir(await characterImagesDir(id))).toEqual([imported.fileName]);
  });

  it('同名同内容复用同一文件，不覆盖', async () => {
    const id = await characterId();
    const payload = {
      originalName: '设定图.png',
      bytes: new Uint8Array([9, 8, 7]),
      pixelWidth: 10,
      pixelHeight: 10,
    };
    const first = await images.importBytes({ kind: 'character', characterId: id }, payload);
    const second = await images.importBytes({ kind: 'character', characterId: id }, payload);
    expect(second.fileName).toBe(first.fileName);
    expect(await readdir(await characterImagesDir(id))).toHaveLength(1);
  });

  it('同名不同内容不覆盖，生成不同文件', async () => {
    const id = await characterId();
    const first = await images.importBytes(
      { kind: 'character', characterId: id },
      { originalName: '图.png', bytes: new Uint8Array([1]), pixelWidth: 1, pixelHeight: 1 },
    );
    const second = await images.importBytes(
      { kind: 'character', characterId: id },
      { originalName: '图.png', bytes: new Uint8Array([2]), pixelWidth: 1, pixelHeight: 1 },
    );
    expect(second.fileName).not.toBe(first.fileName);
    expect(await readdir(await characterImagesDir(id))).toHaveLength(2);
  });

  it('不支持的格式被拒绝；扩展名大小写不敏感', async () => {
    const id = await characterId();
    await expect(
      images.importBytes(
        { kind: 'character', characterId: id },
        { originalName: '图.bmp', bytes: new Uint8Array([1]), pixelWidth: 1, pixelHeight: 1 },
      ),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });

    const upper = await images.importBytes(
      { kind: 'character', characterId: id },
      { originalName: '图.PNG', bytes: new Uint8Array([1]), pixelWidth: 1, pixelHeight: 1 },
    );
    expect(upper.fileName.endsWith('.png')).toBe(true);
  });

  it('超过 20MB 标记 oversize，但仍入库', async () => {
    const id = await characterId();
    const imported = await images.importBytes(
      { kind: 'character', characterId: id },
      { originalName: '大图.jpg', bytes: new Uint8Array([1, 2, 3]), pixelWidth: 1, pixelHeight: 1 },
      { maxBytes: 2 },
    );
    expect(imported.oversize).toBe(true);
    expect(await readdir(await characterImagesDir(id))).toContain(imported.fileName);
  });

  it('空内容被拒绝，不存在的角色返回 NOT_FOUND', async () => {
    const id = await characterId();
    await expect(
      images.importBytes(
        { kind: 'character', characterId: id },
        { originalName: '空.png', bytes: new Uint8Array([]), pixelWidth: 1, pixelHeight: 1 },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await expect(
      images.importBytes(
        { kind: 'character', characterId: 'no-such-character' },
        { originalName: '图.png', bytes: new Uint8Array([1]), pixelWidth: 1, pixelHeight: 1 },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('入库是拷贝：删掉源文件后数据根里的图片仍可用', async () => {
    const id = await characterId();
    const sourcePath = path.join(root, '外部源图.png');
    const sourceBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    await writeFile(sourcePath, sourceBytes);
    const imported = await images.importBytes(
      { kind: 'character', characterId: id },
      {
        originalName: '外部源图.png',
        bytes: await readFile(sourcePath),
        pixelWidth: 8,
        pixelHeight: 8,
      },
    );
    await rm(sourcePath, { force: true });

    expect(await fileExists(sourcePath)).toBe(false);
    const stored = path.join(await characterImagesDir(id), imported.fileName);
    expect(await fileExists(stored)).toBe(true);
    expect(await readFile(stored)).toEqual(Buffer.from(sourceBytes));
  });

  it('词条池同内容重复入库去重，只占一份空间', async () => {
    const payload = {
      originalName: '共享参考.png',
      bytes: new Uint8Array([7, 7, 7]),
      pixelWidth: 10,
      pixelHeight: 10,
    };
    const first = await images.importBytes({ kind: 'term' }, payload);
    const second = await images.importBytes({ kind: 'term' }, payload);
    expect(second.fileName).toBe(first.fileName);
    const files = await readdir(path.join(root, '词条', '图片'));
    expect(files.filter((name) => name !== FILE_TERM_IMAGE_NAMES)).toEqual([first.fileName]);
    expect(files).toContain(FILE_TERM_IMAGE_NAMES);
  });

  it('词条参考图入库到 词条/图片，URL 为 qws://term/', async () => {
    const imported = await images.importBytes(
      { kind: 'term' },
      { originalName: '参考图.webp', bytes: new Uint8Array([4, 4, 4]), pixelWidth: 20, pixelHeight: 30 },
    );
    expect(imported.fileName).toMatch(/^参考图-[0-9a-f]{8}\.webp$/);
    expect(imported.url.startsWith('qws://term/')).toBe(true);
    const files = await readdir(path.join(root, '词条', '图片'));
    expect(files.filter((name) => name !== FILE_TERM_IMAGE_NAMES)).toEqual([imported.fileName]);
    expect(files).toContain(FILE_TERM_IMAGE_NAMES);
  });
});

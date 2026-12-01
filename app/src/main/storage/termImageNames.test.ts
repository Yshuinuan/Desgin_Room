import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { termThumbnailUrl } from '../../shared/urls';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists } from './atomic';
import { CharacterRepository } from './characterRepo';
import { ensureDataRoot } from './dataRoot';
import { ImageStore } from './imageStore';
import { TermImageNameStore } from './termImageNames';
import { TermRepository } from './termRepo';

let root: string;
let characters: CharacterRepository;
let terms: TermRepository;
let images: ImageStore;
let imagesDir: string;
let sidecarPath: string;

beforeEach(async () => {
  root = await createTempRoot('qws-term-names-');
  await ensureDataRoot(root);
  characters = new CharacterRepository(root);
  terms = new TermRepository(root, () => characters.scanAll());
  images = new ImageStore(root, characters);
  imagesDir = path.join(root, '词条', '图片');
  sidecarPath = path.join(imagesDir, '原始名.json');
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function readSidecar(): Promise<Record<string, string>> {
  try {
    const raw = JSON.parse(await readFile(sidecarPath, 'utf8')) as {
      version?: unknown;
      names?: Record<string, string>;
    };
    return raw.names ?? {};
  } catch {
    return {};
  }
}

async function importTerm(originalName: string, bytes = [1, 2, 3]): Promise<string> {
  const imported = await images.importBytes(
    { kind: 'term' },
    {
      originalName,
      bytes: new Uint8Array(bytes),
      pixelWidth: 10,
      pixelHeight: 10,
    },
  );
  return imported.fileName;
}

describe('sidecar 导入与读取（AC1/AC2）', () => {
  it('term 导入写 sidecar；图库孤儿显示原名；sidecar 不算图片', async () => {
    const fileName = await importTerm('领口局部.png');
    expect(await readSidecar()).toEqual({ [fileName]: '领口局部.png' });
    const raw = JSON.parse(await readFile(sidecarPath, 'utf8')) as {
      version: number;
      names: Record<string, string>;
    };
    expect(raw).toEqual({ version: 1, names: { [fileName]: '领口局部.png' } });

    const library = await terms.imageLibrary();
    expect(library.images).toHaveLength(1);
    expect(library.images[0]).toMatchObject({
      fileName,
      originalName: '领口局部.png',
      missing: false,
      references: [],
      thumbnailUrl: termThumbnailUrl(fileName),
    });
    expect(library.orphanCount).toBe(1);
  });

  it('重新构造 repo（模拟重启）后待归类仍显示原名', async () => {
    const fileName = await importTerm('背面参考.jpg');
    const restartedTerms = new TermRepository(root, () => characters.scanAll());

    const library = await restartedTerms.imageLibrary();
    expect(library.images.find((image) => image.fileName === fileName)?.originalName).toBe(
      '背面参考.jpg',
    );
    expect(await new TermImageNameStore(root).get(fileName)).toBe('背面参考.jpg');
  });

  it('character 图片不写 sidecar', async () => {
    const bundle = await characters.create({ name: '原名字符' });
    await images.importBytes(
      { kind: 'character', characterId: bundle.meta.id },
      {
        originalName: '角色图.png',
        bytes: new Uint8Array([9, 9, 9]),
        pixelWidth: 10,
        pixelHeight: 10,
      },
    );
    expect(await fileExists(sidecarPath)).toBe(false);
    expect(await readSidecar()).toEqual({});
  });

  it('并发导入不同图时 sidecar 不丢项（读改写串行）', async () => {
    const files = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        images.importBytes(
          { kind: 'term' },
          {
            originalName: `并发-${index}.png`,
            bytes: new Uint8Array([index, index, index]),
            pixelWidth: 10,
            pixelHeight: 10,
          },
        ),
      ),
    );
    const sidecar = await readSidecar();
    expect(Object.keys(sidecar)).toHaveLength(6);
    for (const file of files) {
      expect(sidecar[file.fileName]).toBe(file.originalName);
    }
  });
});

describe('同内容去重（AC4）', () => {
  it('重复导入一个 fileName，sidecar 只有一项且不覆盖已有非空名', async () => {
    const first = await importTerm('共享.png', [7, 7, 7]);
    const second = await importTerm('共享.PNG', [7, 7, 7]);
    expect(second).toBe(first);
    expect(await readSidecar()).toEqual({ [first]: '共享.png' });

    const library = await terms.imageLibrary();
    expect(library.images).toHaveLength(1);
    expect(library.images[0].originalName).toBe('共享.png');
  });
});

describe('批量归类（AC3）', () => {
  it('多张导入→批量归同一词条→重启后词条/图库都显示原名', async () => {
    const a = await importTerm('正面.png');
    const b = await importTerm('侧面.png');
    const term = await terms.save({ name: '袴' });

    await terms.assignImages({
      fileNames: [a, b],
      termIds: [term.term.id],
    });

    const saved = (await terms.list()).find((item) => item.id === term.term.id);
    expect(saved?.images.map((image) => image.originalName)).toEqual(['正面.png', '侧面.png']);
    expect(await readSidecar()).toMatchObject({
      [a]: '正面.png',
      [b]: '侧面.png',
    });

    const restarted = new TermRepository(root, () => characters.scanAll());
    const library = await restarted.imageLibrary();
    expect(library.images.find((image) => image.fileName === a)?.originalName).toBe('正面.png');
    expect(library.images.find((image) => image.fileName === b)?.originalName).toBe('侧面.png');
  });

  it('assign 的 originalNames 优先写进词条；sidecar 非空不覆盖', async () => {
    const fileName = await importTerm('导入名.png');
    const term = await terms.save({ name: '立领' });
    await terms.assignImages({
      fileNames: [fileName],
      termIds: [term.term.id],
      originalNames: { [fileName]: '自定义名.png' },
    });

    const saved = (await terms.list()).find((item) => item.id === term.term.id);
    expect(saved?.images[0].originalName).toBe('自定义名.png');
    expect(await readSidecar()).toEqual({ [fileName]: '导入名.png' });

    // 图库优先用词条引用里的原名（即使 sidecar 还是导入名）。
    expect(
      (await terms.imageLibrary()).images.find((image) => image.fileName === fileName)?.originalName,
    ).toBe('自定义名.png');

    // 移除关联后文件留下、sidecar 保留，待归类仍显示原名。
    await terms.removeImage(term.term.id, fileName);
    expect(
      (await terms.imageLibrary()).images.find((image) => image.fileName === fileName),
    ).toMatchObject({ originalName: '导入名.png', references: [] });
  });

  it('sidecar 缺失时 assign 用调用方原名并补写 sidecar', async () => {
    await mkdir(imagesDir, { recursive: true });
    await writeFile(path.join(imagesDir, '手放.png'), 'x', 'utf8');
    const term = await terms.save({ name: '手放' });
    await terms.assignImages({
      fileNames: ['手放.png'],
      termIds: [term.term.id],
      originalNames: { '手放.png': '手放原名.png' },
    });
    expect(await readSidecar()).toEqual({ '手放.png': '手放原名.png' });
    expect(
      (await terms.list()).find((item) => item.id === term.term.id)?.images[0].originalName,
    ).toBe('手放原名.png');
  });
});

describe('删除与清理（AC5/AC6）', () => {
  it('deleteImages 删 deleted/missing 的 sidecar 项，失败/未删的保留', async () => {
    const a = await importTerm('删除我.png');
    const b = await importTerm('孤儿.png');
    const term = await terms.save({
      name: '袴',
      images: [{ fileName: a, originalName: '删除我.png' }],
    });
    // 构造一个 stale sidecar 项（文件不存在、无引用）。
    await new TermImageNameStore(root).setIfMissing('missing.png', '缺失.png');

    const result = await terms.deleteImages({ fileNames: [a, 'missing.png', b] });
    expect(result.deleted.sort()).toEqual([a, b].sort());
    expect(result.missing).toEqual(['missing.png']);
    expect(result.failures).toEqual([]);
    expect(await readSidecar()).toEqual({});

    const saved = (await terms.list()).find((item) => item.id === term.term.id);
    expect(saved?.images).toEqual([]);
  });

  it('词条删除只删不再被引用的 sidecar；seed 清理同样', async () => {
    const shared = await importTerm('共享.png');
    const only = await importTerm('独有.png');
    const t1 = await terms.save({
      name: '甲',
      images: [{ fileName: shared, originalName: '共享.png' }],
    });
    const t2 = await terms.save({
      name: '乙',
      images: [
        { fileName: shared, originalName: '共享.png' },
        { fileName: only, originalName: '独有.png' },
      ],
    });
    expect(await readSidecar()).toMatchObject({ [shared]: '共享.png', [only]: '独有.png' });

    await terms.remove(t1.term.id);
    // shared 仍被乙引用，sidecar 保留
    expect(await readSidecar()).toMatchObject({ [shared]: '共享.png', [only]: '独有.png' });

    await terms.remove(t2.term.id);
    expect(await readSidecar()).toEqual({});

    const seedImage = await importTerm('种子.png');
    await terms.save(
      { name: '种子', images: [{ fileName: seedImage, originalName: '种子.png' }] },
      { id: 'seed0001' },
    );
    await terms.removeSeedTerm('seed0001');
    expect(await readSidecar()).toEqual({});
  });
});

describe('兼容（AC7/AC8）', () => {
  it('sidecar 缺失/坏 JSON 时图库可用并回退 fileName；坏文件可在下次写入时修复', async () => {
    await mkdir(imagesDir, { recursive: true });
    await writeFile(path.join(imagesDir, '孤儿.png'), 'x', 'utf8');
    await writeFile(sidecarPath, '{坏掉的 JSON', 'utf8');

    const library = await terms.imageLibrary();
    expect(library.images.find((image) => image.fileName === '孤儿.png')?.originalName).toBe(
      '孤儿.png',
    );
    expect(library.orphanCount).toBe(1);

    const imported = await importTerm('修复.png');
    expect(await readSidecar()).toEqual({ [imported]: '修复.png' });
  });

  it('missing 文件仍优先用 sidecar 原名', async () => {
    const fileName = await importTerm('会缺.png');
    await terms.save({
      name: '缺图词条',
      images: [{ fileName, originalName: '' }],
    });
    await rm(path.join(imagesDir, fileName), { force: true });

    const image = (await terms.imageLibrary()).images.find((item) => item.fileName === fileName);
    expect(image).toMatchObject({
      missing: true,
      originalName: '会缺.png',
      thumbnailUrl: null,
    });
  });

  it('sidecar 缺失时引用图仍用词条原名；孤儿回退 fileName', async () => {
    await mkdir(imagesDir, { recursive: true });
    await writeFile(path.join(imagesDir, '引用.png'), 'x', 'utf8');
    await writeFile(path.join(imagesDir, '孤儿.png'), 'x', 'utf8');
    await terms.save({
      name: '袴',
      images: [{ fileName: '引用.png', originalName: '词条里的名字.png' }],
    });

    const library = await terms.imageLibrary();
    expect(library.images.find((image) => image.fileName === '引用.png')?.originalName).toBe(
      '词条里的名字.png',
    );
    expect(library.images.find((image) => image.fileName === '孤儿.png')?.originalName).toBe(
      '孤儿.png',
    );
    expect(await fileExists(sidecarPath)).toBe(false);
  });
});

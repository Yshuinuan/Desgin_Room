import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { TermReferenceImage } from '../../shared/types';
import { termThumbnailUrl } from '../../shared/urls';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists } from './atomic';
import { CharacterRepository } from './characterRepo';
import { ensureDataRoot } from './dataRoot';
import { KindRepository } from './kindsRepo';
import { TermRepository } from './termRepo';

let root: string;
let characters: CharacterRepository;
let kinds: KindRepository;
let terms: TermRepository;
let imagesDir: string;

beforeEach(async () => {
  root = await createTempRoot('qws-gallery-');
  await ensureDataRoot(root);
  characters = new CharacterRepository(root);
  kinds = new KindRepository(root);
  terms = new TermRepository(
    root,
    () => characters.scanAll(),
    () => kinds.getAll(),
  );
  imagesDir = path.join(root, '词条', '图片');
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function addPoolFile(fileName: string, content = `fixture:${fileName}`): Promise<void> {
  await mkdir(imagesDir, { recursive: true });
  await writeFile(path.join(imagesDir, fileName), content, 'utf8');
}

async function addThumbnail(fileName: string, content = 'thumb'): Promise<void> {
  const dir = path.join(imagesDir, '缩略图');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${fileName}.jpg`), content, 'utf8');
}

async function reloadTerm(termId: string): Promise<TermReferenceImage[]> {
  const term = (await terms.list()).find((item) => item.id === termId);
  return term?.images ?? [];
}

describe('addedAt（08 §3.3、AC1）', () => {
  it('旧词条无 addedAt 正常加载；有值必须是合法 ISO', async () => {
    await writeFile(
      path.join(root, '词条', '旧词条-legacy01.json'),
      JSON.stringify({
        id: 'legacy01',
        name: '旧词条',
        aliases: [],
        kind: 'garmentPart',
        summary: '',
        points: [],
        images: [{ fileName: '旧图.png', originalName: '旧图.png' }],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );
    const legacy = (await terms.list()).find((term) => term.id === 'legacy01');
    expect(legacy?.images[0].addedAt).toBeUndefined();

    await expect(
      terms.save({
        name: '坏时间',
        images: [{ fileName: 'a.png', originalName: 'a.png', addedAt: '不是时间' }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      terms.save({
        name: '合法时间',
        images: [{ fileName: 'a.png', originalName: 'a.png', addedAt: '2026-01-01T00:00:00.000Z' }],
      }),
    ).resolves.toMatchObject({ created: true });
  });

  it('编辑词条时按 fileName 保留已有 addedAt，不覆盖', async () => {
    const created = await terms.save({
      name: '袴',
      images: [
        { fileName: 'a.png', originalName: '原A.png', addedAt: '2026-01-02T00:00:00.000Z' },
        { fileName: 'b.png', originalName: '原B.png' },
      ],
    });
    // 模拟 P3d 编辑词条时只回传 fileName/originalName，没有带 addedAt。
    const saved = await terms.save({
      id: created.term.id,
      name: '袴',
      images: [
        { fileName: 'a.png', originalName: '原A.png' },
        { fileName: 'b.png', originalName: '原B.png' },
      ],
    });
    expect(saved.term.images.find((image) => image.fileName === 'a.png')?.addedAt).toBe(
      '2026-01-02T00:00:00.000Z',
    );
    expect(saved.term.images.find((image) => image.fileName === 'b.png')?.addedAt).toBeUndefined();
  });
});

describe('imageLibrary（08 §3.2、AC2/AC3）', () => {
  it('磁盘 ∪ 引用：多词条引用、孤儿、missing、addedAt/mtime、缩略图 URL 与格式', async () => {
    await addPoolFile('a.png', 'aaaa');
    await addPoolFile('b.png', 'bbbbbb');
    await addPoolFile('c.webp', 'webp');
    await addPoolFile('d.jpg', 'jpeg');
    await addPoolFile('说明.txt', 'not an image');
    await addThumbnail('a.png', 'cached-thumb');

    await terms.save({
      name: '袴',
      images: [
        { fileName: 'a.png', originalName: '原A.png', addedAt: '2026-01-02T00:00:00.000Z' },
        { fileName: '缺.png', originalName: '缺图.png', addedAt: '2026-01-01T00:00:00.000Z' },
      ],
    });
    await terms.save({
      name: '巫女服',
      images: [
        { fileName: 'a.png', originalName: '原A.png', addedAt: '2026-01-03T00:00:00.000Z' },
      ],
    });

    const library = await terms.imageLibrary();
    const a = library.images.find((image) => image.fileName === 'a.png');
    expect(a).toMatchObject({
      missing: false,
      originalName: '原A.png',
      addedAt: '2026-01-03T00:00:00.000Z',
      thumbnailUrl: termThumbnailUrl('a.png'),
    });
    expect(a?.references).toHaveLength(2);
    expect(a?.references.map((reference) => reference.termName).sort()).toEqual(
      ['巫女服', '袴'].sort(),
    );
    expect(a?.sizeBytes).toBe(4);
    expect(a?.mtime).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const orphan = library.images.find((image) => image.fileName === 'b.png');
    expect(orphan).toMatchObject({
      missing: false,
      originalName: 'b.png',
      references: [],
      thumbnailUrl: termThumbnailUrl('b.png'),
    });

    const webp = library.images.find((image) => image.fileName === 'c.webp');
    expect(webp).toMatchObject({ references: [], thumbnailUrl: null });

    const jpg = library.images.find((image) => image.fileName === 'd.jpg');
    expect(jpg?.thumbnailUrl).toBe(termThumbnailUrl('d.jpg'));

    const missing = library.images.find((image) => image.fileName === '缺.png');
    expect(missing).toMatchObject({
      missing: true,
      references: [{ termName: '袴' }],
      thumbnailUrl: null,
    });
    expect(missing?.sizeBytes).toBeUndefined();

    // 缩略图缓存目录不参与图库：没有 c.webp 卡、缩略图本身也不出现；非图片杂文件忽略。
    expect(library.images.map((image) => image.fileName)).not.toContain('缩略图');
    expect(library.images.map((image) => image.fileName)).not.toContain('说明.txt');
    expect(library.orphanCount).toBe(3); // b.png、c.webp、d.jpg；missing 不算孤儿
  });

  it('旧图没有 addedAt 时用文件 mtime 兜底；孤儿 originalName=fileName', async () => {
    await addPoolFile('old.png', 'old');
    const info = await stat(path.join(imagesDir, 'old.png'));
    const library = await terms.imageLibrary();
    const image = library.images.find((item) => item.fileName === 'old.png');
    expect(image?.addedAt).toBe(info.mtime.toISOString());
  });
});

describe('assignImages（08 R3、AC4）', () => {
  it('多图多词条：已存在跳过、新加写 addedAt、originalName 映射回退', async () => {
    await addPoolFile('a.png');
    await addPoolFile('b.png');
    await addPoolFile('c.png');
    const t1 = await terms.save({
      name: '甲',
      images: [{ fileName: 'a.png', originalName: '旧A.png', addedAt: '2025-01-01T00:00:00.000Z' }],
    });
    const t2 = await terms.save({ name: '乙' });

    const result = await terms.assignImages({
      fileNames: ['a.png', 'b.png'],
      termIds: [t1.term.id, t2.term.id],
      originalNames: { 'b.png': '原B.png' },
    });
    expect(result.addedCount).toBe(3);
    expect(result.skippedCount).toBe(1);

    const first = result.updated.find((item) => item.term.id === t1.term.id);
    expect(first?.added).toEqual(['b.png']);
    expect(first?.skipped).toEqual(['a.png']);
    const firstImages = await reloadTerm(t1.term.id);
    expect(firstImages.find((image) => image.fileName === 'a.png')?.addedAt).toBe(
      '2025-01-01T00:00:00.000Z',
    );
    expect(firstImages.find((image) => image.fileName === 'b.png')).toMatchObject({
      originalName: '原B.png',
    });
    expect(firstImages.find((image) => image.fileName === 'b.png')?.addedAt).toMatch(/^\d{4}-/);

    const secondImages = await reloadTerm(t2.term.id);
    expect(secondImages.map((image) => image.fileName).sort()).toEqual(['a.png', 'b.png']);
    expect(secondImages.every((image) => image.addedAt)).toBe(true);

    // 孤儿图没有 originalNames 映射时回退 fileName。
    await terms.assignImages({ fileNames: ['c.png'], termIds: [t2.term.id] });
    expect((await reloadTerm(t2.term.id)).find((image) => image.fileName === 'c.png')).toMatchObject({
      originalName: 'c.png',
    });

    // 已存在但没有 addedAt 的图只跳过，不回填（旧数据不强制回填）。
    await addPoolFile('old.png');
    const t3 = await terms.save({
      name: '丙',
      images: [{ fileName: 'old.png', originalName: 'old.png' }],
    });
    const skipped = await terms.assignImages({
      fileNames: ['old.png'],
      termIds: [t3.term.id],
    });
    expect(skipped.skippedCount).toBe(1);
    expect((await reloadTerm(t3.term.id)).find((image) => image.fileName === 'old.png')?.addedAt)
      .toBeUndefined();
  });

  it('缺失文件 / 缺失词条整批拒绝，不写半截', async () => {
    await addPoolFile('a.png');
    const t1 = await terms.save({
      name: '甲',
      images: [{ fileName: 'a.png', originalName: 'a.png' }],
    });

    await expect(
      terms.assignImages({
        fileNames: ['a.png', '不存在.png'],
        termIds: [t1.term.id],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', detail: { missing: ['不存在.png'] } });
    expect(await reloadTerm(t1.term.id)).toHaveLength(1);

    await expect(
      terms.assignImages({ fileNames: ['a.png'], termIds: ['no-such-term'] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', detail: { missingTermIds: ['no-such-term'] } });
    expect(await reloadTerm(t1.term.id)).toHaveLength(1);
  });
});

describe('removeImage / deleteImages（08 R4、AC5/AC6）', () => {
  it('removeImage 只断关联，文件保留；无引用后变孤儿且再次移除是 no-op', async () => {
    await addPoolFile('a.png');
    const t1 = await terms.save({
      name: '甲',
      images: [{ fileName: 'a.png', originalName: 'a.png' }],
    });
    const t2 = await terms.save({
      name: '乙',
      images: [{ fileName: 'a.png', originalName: 'a.png' }],
    });

    const removed = await terms.removeImage(t1.term.id, 'a.png');
    expect(removed.removed).toBe(true);
    expect(await fileExists(path.join(imagesDir, 'a.png'))).toBe(true);
    expect(await reloadTerm(t1.term.id)).toEqual([]);
    expect(await reloadTerm(t2.term.id)).toHaveLength(1);

    const noop = await terms.removeImage(t1.term.id, 'a.png');
    expect(noop.removed).toBe(false);

    await terms.removeImage(t2.term.id, 'a.png');
    const library = await terms.imageLibrary();
    expect(library.images.find((image) => image.fileName === 'a.png')?.references).toEqual([]);
    expect(library.orphanCount).toBe(1);
    await expect(terms.removeImage('no-such-term', 'a.png')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('deleteImages 清掉所有引用、删原图与缩略图、missing 有明细', async () => {
    await addPoolFile('a.png');
    await addPoolFile('b.png');
    await addThumbnail('a.png');
    await addThumbnail('b.png');
    await addThumbnail('missing.png');

    const t1 = await terms.save({
      name: '甲',
      images: [
        { fileName: 'a.png', originalName: 'a.png', addedAt: '2026-01-01T00:00:00.000Z' },
        { fileName: 'b.png', originalName: 'b.png' },
        { fileName: 'missing.png', originalName: 'missing.png' },
      ],
    });
    const t2 = await terms.save({
      name: '乙',
      images: [{ fileName: 'a.png', originalName: 'a.png' }],
    });

    const result = await terms.deleteImages({ fileNames: ['a.png', 'missing.png', 'b.png'] });
    expect(result.deleted.sort()).toEqual(['a.png', 'b.png']);
    expect(result.missing).toEqual(['missing.png']);
    expect(result.failures).toEqual([]);
    expect(await reloadTerm(t1.term.id)).toEqual([]);
    expect(await reloadTerm(t2.term.id)).toEqual([]);
    for (const name of ['a.png', 'b.png', 'missing.png']) {
      expect(await fileExists(path.join(imagesDir, name))).toBe(false);
      expect(await fileExists(path.join(imagesDir, '缩略图', `${name}.jpg`))).toBe(false);
    }

    const again = await terms.deleteImages({ fileNames: ['a.png'] });
    expect(again).toMatchObject({ deleted: [], missing: ['a.png'], failures: [] });

    const unsafe = await terms.deleteImages({ fileNames: ['../evil.png'] });
    expect(unsafe.deleted).toEqual([]);
    expect(unsafe.failures[0]).toMatchObject({ fileName: '../evil.png' });
  });

  it('词条删除 / 种子清理补删不再被引用的缩略图', async () => {
    await addPoolFile('shared.png');
    await addPoolFile('only.png');
    await addThumbnail('shared.png');
    await addThumbnail('only.png');

    const t1 = await terms.save({
      name: '甲',
      images: [{ fileName: 'shared.png', originalName: 'shared.png' }],
    });
    const t2 = await terms.save({
      name: '乙',
      images: [
        { fileName: 'shared.png', originalName: 'shared.png' },
        { fileName: 'only.png', originalName: 'only.png' },
      ],
    });

    await terms.remove(t1.term.id);
    // shared 仍被乙引用：原图与缩略图都保留
    expect(await fileExists(path.join(imagesDir, 'shared.png'))).toBe(true);
    expect(await fileExists(path.join(imagesDir, '缩略图', 'shared.png.jpg'))).toBe(true);

    await terms.remove(t2.term.id);
    expect(await fileExists(path.join(imagesDir, 'shared.png'))).toBe(false);
    expect(await fileExists(path.join(imagesDir, '缩略图', 'shared.png.jpg'))).toBe(false);
    expect(await fileExists(path.join(imagesDir, 'only.png'))).toBe(false);
    expect(await fileExists(path.join(imagesDir, '缩略图', 'only.png.jpg'))).toBe(false);
  });

  it('removeSeedTerm 也补删缩略图', async () => {
    await addPoolFile('seed.png');
    await addThumbnail('seed.png');
    await terms.save(
      { name: '种子词条', images: [{ fileName: 'seed.png', originalName: 'seed.png' }] },
      { id: 'seed0001' },
    );
    await terms.removeSeedTerm('seed0001');
    expect(await fileExists(path.join(imagesDir, 'seed.png'))).toBe(false);
    expect(await fileExists(path.join(imagesDir, '缩略图', 'seed.png.jpg'))).toBe(false);
  });
});

describe('2000 文件图库扫描（AC9）', () => {
  it('一次目录扫描 + 词条 JSON，不读原图；记录耗时', async () => {
    const total = 2000;
    for (let start = 0; start < total; start += 100) {
      await Promise.all(
        Array.from({ length: Math.min(100, total - start) }, (_, offset) => {
          const index = start + offset;
          return writeFile(path.join(imagesDir, `f-${String(index).padStart(4, '0')}.png`), 'x');
        }),
      );
    }
    const t1 = await terms.save({
      name: '甲',
      images: [
        { fileName: 'f-0000.png', originalName: 'f-0000.png' },
        { fileName: 'f-0001.png', originalName: 'f-0001.png' },
      ],
    });
    expect(t1.created).toBe(true);

    const startedAt = Date.now();
    const library = await terms.imageLibrary();
    const elapsedMs = Date.now() - startedAt;
    expect(library.images).toHaveLength(total);
    expect(library.orphanCount).toBe(total - 2);
    expect(library.images.find((image) => image.fileName === 'f-0000.png')?.references).toHaveLength(
      1,
    );
    // 只做目录/元数据扫描，2000 个文件应远低于数秒级；记录真实耗时供报告。
    console.log(`[gallery] 2000 files scanned in ${elapsedMs}ms`);
    expect(elapsedMs).toBeLessThan(8000);
    expect(await readdir(path.join(imagesDir, '缩略图')).catch(() => [])).toEqual([]);
  }, 30000);
});

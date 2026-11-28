import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { CanvasDoc } from '../../shared/types';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists } from './atomic';
import { CharacterRepository } from './characterRepo';
import { ensureDataRoot } from './dataRoot';
import { ImageStore } from './imageStore';
import { KindRepository } from './kindsRepo';
import { TermRepository } from './termRepo';

let root: string;
let characters: CharacterRepository;
let terms: TermRepository;
let images: ImageStore;

beforeEach(async () => {
  root = await createTempRoot('qws-term-');
  await ensureDataRoot(root);
  characters = new CharacterRepository(root);
  terms = new TermRepository(
    root,
    () => characters.scanAll(),
    () => new KindRepository(root).getAll(),
  );
  images = new ImageStore(root, characters);
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function createCharacterWithCards(termIds: string[]): Promise<string> {
  const bundle = await characters.create({ name: `引用角色-${termIds.length}` });
  const elements = termIds.map((termId, index) => ({
    id: `card-${index}`,
    type: 'termCard' as const,
    x: index * 120,
    y: 0,
    width: 100,
    height: 60,
    z: index + 1,
    termId,
  }));
  const doc: CanvasDoc = {
    characterId: bundle.meta.id,
    categories: [],
    containers: [
      {
        id: 'container-1',
        title: '容器',
        categoryId: null,
        note: '',
        colorIndex: 0,
        order: 1,
        shape: { kind: 'rect', x: 0, y: 0, width: 400, height: 200 },
        elementIds: elements.map((element) => element.id),
      },
    ],
    elements,
  };
  await characters.save(bundle.meta.id, { meta: bundle.meta, doc });
  return bundle.meta.id;
}

describe('词条唯一性（01 §15 验收 3）', () => {
  it('袴、袴（带空格）视为同一个，褂可以建', async () => {
    const first = await terms.save({ name: '袴' });

    await expect(terms.save({ name: '袴 ' })).rejects.toMatchObject({
      code: 'DUPLICATE_NAME',
      detail: { termId: first.term.id },
    });

    const other = await terms.save({ name: '褂' });
    expect(other.created).toBe(true);
    expect((await terms.list()).map((term) => term.name).sort()).toEqual(['袴', '褂'].sort());
  });

  it('大小写与全半角不敏感', async () => {
    await terms.save({ name: 'ABC' });
    await expect(terms.save({ name: 'ａｂｃ' })).rejects.toMatchObject({ code: 'DUPLICATE_NAME' });
  });

  it('改名时允许保留自己的名字、不允许撞别人', async () => {
    const a = await terms.save({ name: '甲' });
    const b = await terms.save({ name: '乙' });
    await expect(terms.save({ id: a.term.id, name: '甲' })).resolves.toMatchObject({
      created: false,
    });
    await expect(terms.save({ id: a.term.id, name: '乙' })).rejects.toMatchObject({
      code: 'DUPLICATE_NAME',
    });
    expect(b.term.name).toBe('乙');
  });

  it('名称为空被拒绝', async () => {
    await expect(terms.save({ name: '   ' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('按品类 termKinds 接受自定义类型，未知类型拒绝', async () => {
    const custom = await new KindRepository(root).create({ name: '生物' });
    const saved = await terms.save({ name: '甲', kind: `${custom.id}.part` });
    expect(saved.term.kind).toBe(`${custom.id}.part`);

    await expect(terms.save({ name: '乙', kind: 'unknown.type' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('旧词条里未知的 kind 仍能读入，不丢词条', async () => {
    await writeFile(
      path.join(root, '词条', '未知-unknown1.json'),
      JSON.stringify({
        id: 'unknown1',
        name: '未知类型词条',
        aliases: [],
        kind: 'legacyUnknownKind',
        summary: '',
        points: [],
        images: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );
    const listed = await terms.list();
    expect(listed.find((term) => term.id === 'unknown1')?.kind).toBe('legacyUnknownKind');
  });
});

describe('词条文件', () => {
  it('文件名是「可读名-id8.json」，改名后旧文件删除、id 不变', async () => {
    const created = await terms.save({ name: '袴', kind: 'garmentPart' });
    const id8 = created.term.id.slice(0, 8);
    let files = await readdir(path.join(root, '词条'));
    expect(files).toContain(`袴-${id8}.json`);

    const renamed = await terms.save({ id: created.term.id, name: '袴裙' });
    expect(renamed.term.id).toBe(created.term.id);
    expect(renamed.created).toBe(false);

    files = await readdir(path.join(root, '词条'));
    expect(files).toContain(`袴裙-${id8}.json`);
    expect(files).not.toContain(`袴-${id8}.json`);
  });

  it('损坏的词条文件会报错并带路径，不静默跳过', async () => {
    const created = await terms.save({ name: '袴' });
    const files = await readdir(path.join(root, '词条'));
    const termFile = files.find((file) => file.endsWith('.json')) as string;
    const filePath = path.join(root, '词条', termFile);
    await writeFile(filePath, '{ broken', 'utf8');

    try {
      await terms.list();
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toMatchObject({ code: 'PARSE_ERROR' });
      expect(String((error as Error).message)).toContain(filePath);
    }
    expect(await readFile(filePath, 'utf8')).toBe('{ broken');
    expect(created.term.id).toBeTruthy();
  });
});

describe('引用与删除保护（R10）', () => {
  it('引用数按卡片算，删除被拒绝并返回位置', async () => {
    const hakama = await terms.save({ name: '袴', kind: 'garmentPart' });
    const other = await terms.save({ name: '立领', kind: 'garmentPart' });
    const characterId = await createCharacterWithCards([hakama.term.id, hakama.term.id, other.term.id]);

    const scan = await terms.references(hakama.term.id);
    expect(scan.count).toBe(2);
    expect(scan.references).toHaveLength(2);
    expect(scan.references[0]).toMatchObject({ characterId, containerTitle: '容器' });

    await expect(terms.remove(hakama.term.id)).rejects.toMatchObject({
      code: 'IN_USE',
      detail: { count: 2 },
    });
    expect((await terms.list()).some((term) => term.id === hakama.term.id)).toBe(true);
  });

  it('引用清空后可以删除；无引用词条直接删除', async () => {
    const hakama = await terms.save({ name: '袴' });
    const empty = await terms.save({ name: '毛呢' });
    await terms.remove(empty.term.id);
    expect((await terms.list()).some((term) => term.id === empty.term.id)).toBe(false);

    const characterId = await createCharacterWithCards([hakama.term.id]);
    const bundle = await characters.load(characterId);
    await characters.save(characterId, {
      meta: bundle.meta,
      doc: { ...bundle.doc, elements: [], containers: [] },
    });
    await expect(terms.remove(hakama.term.id)).resolves.toBeUndefined();
    expect((await terms.list()).some((term) => term.id === hakama.term.id)).toBe(false);
  });

  it('有角色文档损坏时拒绝删除，避免误删仍被引用的词条', async () => {
    const hakama = await terms.save({ name: '袴' });
    const characterId = await createCharacterWithCards([hakama.term.id]);
    const folder = (await characters.findFolder(characterId)) as string;
    await writeFile(path.join(root, '收藏品', folder, '画布.json'), '{ broken', 'utf8');

    await expect(terms.remove(hakama.term.id)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect((await terms.list()).some((term) => term.id === hakama.term.id)).toBe(true);
  });

  it('listWithStats 带上每个词条的卡片引用数', async () => {
    const hakama = await terms.save({ name: '袴' });
    const empty = await terms.save({ name: '毛呢' });
    await createCharacterWithCards([hakama.term.id, hakama.term.id]);

    const stats = await terms.listWithStats();
    expect(stats.find((term) => term.id === hakama.term.id)?.referenceCount).toBe(2);
    expect(stats.find((term) => term.id === empty.term.id)?.referenceCount).toBe(0);
  });
});

describe('词条参考图', () => {
  it('删除词条时只删除只属于它的参考图', async () => {
    const first = await terms.save({ name: '袴' });
    const second = await terms.save({ name: '立领' });
    const imported = await images.importBytes(
      { kind: 'term' },
      {
        originalName: '参考图.png',
        bytes: new Uint8Array([1, 2, 3, 4]),
        pixelWidth: 10,
        pixelHeight: 10,
      },
    );
    await terms.save({ id: first.term.id, name: '袴', images: [imported] });
    await terms.save({ id: second.term.id, name: '立领', images: [imported] });

    const imagesDir = path.join(root, '词条', '图片');
    expect(await fileExists(path.join(imagesDir, imported.fileName))).toBe(true);

    await terms.remove(first.term.id);
    // 另一个词条还在用同一张图，文件必须保留
    expect(await fileExists(path.join(imagesDir, imported.fileName))).toBe(true);

    await terms.remove(second.term.id);
    expect(await fileExists(path.join(imagesDir, imported.fileName))).toBe(false);
  });
});

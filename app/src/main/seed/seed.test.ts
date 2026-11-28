import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { termIsEmpty } from '../../shared/domain';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { QwsService } from '../storage/service';
import { runSeed, SEED_CHARACTER_ID } from './seed';

let root: string;
const silent = (): void => undefined;

beforeEach(async () => {
  root = await createTempRoot('qws-seed-');
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('种子数据（R17）', () => {
  it('写入 1 个示例角色、6 个词条、两套模板，摘要统计正确', async () => {
    const result = await runSeed({ dataRoot: root, log: silent });
    expect(result.skipped).toBe(false);
    expect(result.characterId).toBe(SEED_CHARACTER_ID);
    expect(result.summary).toMatchObject({
      outfitCount: 2,
      actionCount: 1,
      categoryCount: 3,
      progress: 42,
      unarchivedCount: 2,
      elementCount: 10,
    });
    expect(result.termIds).toHaveLength(6);

    const service = new QwsService(root);
    const characters = await service.characters.list();
    expect(characters).toHaveLength(1);
    expect(characters[0].name).toBe('示例角色·巫女');

    const templates = await service.templates.getAll();
    expect(templates).toHaveLength(2);
    expect(templates.find((template) => template.kind === 'outfit')?.items).toHaveLength(10);
    expect(templates.find((template) => template.kind === 'action')?.items).toHaveLength(8);

    const terms = await service.terms.list();
    expect(terms).toHaveLength(6);
  });

  it('种子覆盖：进度、未归档、一词多条引用、有引用词条、空词条', async () => {
    await runSeed({ dataRoot: root, log: silent });
    const service = new QwsService(root);
    const stats = await service.terms.listWithStats();

    const hakama = stats.find((term) => term.name === '袴');
    const tasuki = stats.find((term) => term.name === '襷');
    const wool = stats.find((term) => term.name === '毛呢');
    expect(hakama?.referenceCount).toBe(2);
    expect(tasuki?.referenceCount).toBe(1);
    expect(wool?.referenceCount).toBe(0);
    expect(tasuki && termIsEmpty(tasuki)).toBe(true);
    expect(wool && termIsEmpty(wool)).toBe(true);

    const references = await service.terms.references(hakama?.id as string);
    expect(references.count).toBe(2);
    expect(references.references).toHaveLength(2);

    const bundle = await service.characters.load(SEED_CHARACTER_ID);
    const types = bundle.doc.elements.map((element) => element.type);
    for (const type of ['image', 'text', 'arrow', 'termCard'] as const) {
      expect(types).toContain(type);
    }
  });

  it('种子图片真实存在且是 PNG', async () => {
    await runSeed({ dataRoot: root, log: silent });
    const service = new QwsService(root);
    const bundle = await service.characters.load(SEED_CHARACTER_ID);
    const folder = (await service.characters.findFolder(SEED_CHARACTER_ID)) as string;

    for (const element of bundle.doc.elements) {
      if (element.type !== 'image') continue;
      const buffer = await readFile(
        path.join(root, '收藏品', folder, '图片', element.fileName),
      );
      expect(buffer.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
      expect(buffer.byteLength).toBe(element.byteSize);
      expect(element.pixelWidth).toBeGreaterThan(0);
    }
  });

  it('默认不覆盖已有数据：再次运行直接跳过', async () => {
    await runSeed({ dataRoot: root, log: silent });
    const service = new QwsService(root);
    const before = await service.characters.load(SEED_CHARACTER_ID);
    const second = await runSeed({ dataRoot: root, log: silent });

    expect(second.skipped).toBe(true);
    expect(await service.characters.list()).toHaveLength(1);
    const after = await service.characters.load(SEED_CHARACTER_ID);
    expect(after.meta.createdAt).toBe(before.meta.createdAt);
  });

  it('--force 只重建示例角色，保留用户角色与用户词条', async () => {
    await runSeed({ dataRoot: root, log: silent });
    const service = new QwsService(root);
    const userCharacter = await service.characters.create({ name: '用户角色' });
    const userTerm = await service.terms.save({ name: '用户词条' });

    const forced = await runSeed({ dataRoot: root, force: true, log: silent });
    expect(forced.skipped).toBe(false);

    const characters = await service.characters.list();
    expect(characters.map((character) => character.id).sort()).toEqual(
      [SEED_CHARACTER_ID, userCharacter.meta.id].sort(),
    );

    const terms = await service.terms.list();
    expect(terms).toHaveLength(7);
    expect(terms.some((term) => term.id === userTerm.term.id)).toBe(true);
    expect(terms.some((term) => term.name === '袴')).toBe(true);
  });

  it('--force 不删除仍被用户角色引用的种子词条', async () => {
    await runSeed({ dataRoot: root, log: silent });
    const service = new QwsService(root);
    const hakama = (await service.terms.list()).find((term) => term.name === '袴');
    expect(hakama).toBeTruthy();

    const userCharacter = await service.characters.create({ name: '引用种子词条的用户角色' });
    await service.characters.save(userCharacter.meta.id, {
      meta: userCharacter.meta,
      doc: {
        characterId: userCharacter.meta.id,
        categories: [],
        containers: [
          {
            id: 'c1',
            title: '用户容器',
            categoryId: null,
            note: '',
            colorIndex: 0,
            order: 1,
            shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
            elementIds: ['card-1'],
          },
        ],
        elements: [
          {
            id: 'card-1',
            type: 'termCard',
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            z: 1,
            termId: hakama?.id as string,
          },
        ],
      },
    });

    await runSeed({ dataRoot: root, force: true, log: silent });

    const termsAfter = await service.terms.list();
    expect(termsAfter.some((term) => term.id === hakama?.id)).toBe(true);
    const loaded = await service.characters.load(userCharacter.meta.id);
    expect(loaded.doc.elements[0]).toMatchObject({ type: 'termCard', termId: hakama?.id });
  });
});

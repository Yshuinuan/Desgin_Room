import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AI_DEFAULTS } from '../../shared/ai';
import type { CanvasDoc } from '../../shared/types';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists, readJsonFile } from './atomic';
import { CharacterRepository } from './characterRepo';
import { ensureDataRoot } from './dataRoot';
import { KindRepository } from './kindsRepo';
import { QwsService } from './service';

let root: string;

beforeEach(async () => {
  root = await createTempRoot('qws-migration-');
});

afterEach(async () => {
  await removeTempRoot(root);
});

const legacyCanvas: CanvasDoc = {
  characterId: 'legacy-1',
  categories: [
    {
      id: 'old-cat-outfit',
      kind: 'outfit',
      name: '巫女服',
      typeLabel: '古装',
      aliases: [],
      sourceNote: '',
      note: '',
      order: 1,
      disabled: false,
      checklist: [
        { id: 'old-item-1', name: '分层', checked: true, note: '', order: 1 },
        { id: 'old-item-2', name: '配色', checked: false, note: '', order: 2 },
      ],
    },
    {
      id: 'old-cat-action',
      kind: 'action',
      name: '拔刀',
      typeLabel: null,
      aliases: [],
      sourceNote: '',
      note: '',
      order: 2,
      disabled: false,
      checklist: [{ id: 'old-item-3', name: '重心', checked: false, note: '', order: 1 }],
    },
  ],
  containers: [
    {
      id: 'old-con-1',
      title: '上衣',
      categoryId: 'old-cat-outfit',
      note: '旧备注',
      colorIndex: 0,
      order: 1,
      shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
      elementIds: ['old-el-img'],
    },
    {
      id: 'old-con-2',
      title: '腰部',
      categoryId: 'old-cat-outfit',
      note: '',
      colorIndex: 1,
      order: 2,
      shape: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 50 },
        ],
      },
      elementIds: [],
    },
  ],
  elements: [
    {
      id: 'old-el-img',
      type: 'image',
      x: 10,
      y: 20,
      width: 100,
      height: 100,
      z: 1,
      fileName: '图.png',
      originalName: '图.png',
      pixelWidth: 10,
      pixelHeight: 10,
      byteSize: 4,
    },
    {
      id: 'old-el-card',
      type: 'termCard',
      x: 200,
      y: 0,
      width: 60,
      height: 40,
      z: 2,
      termId: 'legacy-term',
    },
  ],
};

interface LegacyFixture {
  folder: string;
  legacyDir: string;
  metaBytes: string;
  canvasBytes: string;
}

async function createLegacyFixture(): Promise<LegacyFixture> {
  const folder = '旧角色-202601010101';
  const legacyDir = path.join(root, '角色', folder);
  await mkdir(path.join(legacyDir, '图片'), { recursive: true });
  await mkdir(path.join(legacyDir, '识图'), { recursive: true });

  const meta = {
    id: 'legacy-1',
    name: '旧角色',
    aliases: ['旧名'],
    source: '旧作',
    tags: ['古装'],
    summary: '迁移测试',
    coverElementId: 'old-el-img',
    note: '旧备注',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
  const metaBytes = JSON.stringify(meta, null, 2);
  const canvasBytes = JSON.stringify(legacyCanvas, null, 2);
  await writeFile(path.join(legacyDir, '角色.json'), metaBytes, 'utf8');
  await writeFile(path.join(legacyDir, '画布.json'), canvasBytes, 'utf8');
  await writeFile(path.join(legacyDir, '图片', '图.png'), 'png!', 'utf8');
  await writeFile(path.join(legacyDir, '识图', '图.png.json'), '{"old":true}', 'utf8');

  await mkdir(path.join(root, '词条'), { recursive: true });
  await writeFile(
    path.join(root, '词条', '袴-legacy01.json'),
    JSON.stringify({
      id: 'legacy-term',
      name: '袴',
      aliases: [],
      kind: 'garmentPart',
      summary: '',
      points: [],
      images: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
    'utf8',
  );

  await mkdir(path.join(root, '模板'), { recursive: true });
  await writeFile(
    path.join(root, '模板', '服装.json'),
    JSON.stringify({ kind: 'outfit', items: [{ name: '旧服装清单', order: 1 }] }),
    'utf8',
  );
  await writeFile(
    path.join(root, '设置.json'),
    JSON.stringify({
      dataVersion: 1,
      schemaVersion: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      ai: { ...AI_DEFAULTS, apiKey: 'legacy-secret' },
    }),
    'utf8',
  );
  return { folder, legacyDir, metaBytes, canvasBytes };
}

describe('v1 → v3 迁移（06 §8.3、R2/R3）', () => {
  it('复制 收藏品/、补 kindId/parentId、备份 角色-v1备份，旧文件不被改写', async () => {
    const fixture = await createLegacyFixture();
    const result = await ensureDataRoot(root);

    expect(result.writable).toBe(true);
    expect(result.migration).toMatchObject({
      migrated: true,
      skipped: false,
      copied: 1,
      fromSchema: 2,
      backupDir: '角色-v1备份',
    });
    expect(result.settings).toMatchObject({
      dataVersion: 3,
      schemaVersion: 3,
      kindsVersion: 1,
      migration: { fromSchema: 2, backupDir: '角色-v1备份', copiedCount: 1 },
    });

    const migratedFolder = path.join(root, '收藏品', fixture.folder);
    expect(await fileExists(path.join(migratedFolder, '收藏品.json'))).toBe(true);
    expect(await fileExists(path.join(migratedFolder, '角色.json'))).toBe(false);
    expect(await fileExists(path.join(migratedFolder, '图片', '图.png'))).toBe(true);
    expect(await fileExists(path.join(migratedFolder, '识图', '图.png.json'))).toBe(true);
    expect(await readFile(path.join(migratedFolder, '识图', '图.png.json'), 'utf8')).toBe(
      '{"old":true}',
    );

    const migratedMeta = (await readJsonFile(path.join(migratedFolder, '收藏品.json'))) as {
      id: string;
      kindId: string;
      name: string;
    };
    expect(migratedMeta).toMatchObject({ id: 'legacy-1', kindId: 'character', name: '旧角色' });

    const migratedCanvas = (await readJsonFile(path.join(migratedFolder, '画布.json'))) as CanvasDoc;
    expect(migratedCanvas.categories.map((category) => category.kindId)).toEqual([
      'outfit',
      'action',
    ]);
    expect(migratedCanvas.containers.map((container) => container.parentId)).toEqual([null, null]);
    expect(migratedCanvas.categories[0].checklist[0].checked).toBe(true);

    // 除新增 kindId / parentId 外，数据逐字段保持不变。
    const expectedCanvas: CanvasDoc = {
      ...legacyCanvas,
      categories: legacyCanvas.categories.map((category) => ({
        ...category,
        kindId: category.kind,
      })),
      containers: legacyCanvas.containers.map((container) => ({ ...container, parentId: null })),
    };
    expect(migratedCanvas).toEqual(expectedCanvas);

    // 词条文件不迁移、不改写；旧 kind 原样可读。
    const service = new QwsService(root);
    const terms = await service.terms.list();
    expect(terms.find((term) => term.id === 'legacy-term')?.kind).toBe('garmentPart');

    // 旧目录改名备份，内容逐字不变。
    const backupDir = path.join(root, '角色-v1备份', fixture.folder);
    expect(await readFile(path.join(backupDir, '角色.json'), 'utf8')).toBe(fixture.metaBytes);
    expect(await readFile(path.join(backupDir, '画布.json'), 'utf8')).toBe(fixture.canvasBytes);
    expect(await fileExists(path.join(root, '角色'))).toBe(false);

    // 词条文件不参与迁移，原样保留。
    expect(await fileExists(path.join(root, '词条', '袴-legacy01.json'))).toBe(true);

    // 品类配置：五类齐全，旧模板合并进 character 预设。
    const character = await new KindRepository(root).get('character');
    expect(character?.categoryPresets.find((preset) => preset.id === 'outfit')?.checklist).toEqual([
      '旧服装清单',
    ]);

    // 摘要/进度保持旧口径：outfit 1/2=50、action 0/1=0，平均 25。
    const repo = new CharacterRepository(root);
    const [summary] = await repo.list();
    expect(summary).toMatchObject({
      id: 'legacy-1',
      kindId: 'character',
      kindName: '角色',
      outfitCount: 1,
      actionCount: 1,
      categoryCount: 2,
      progress: 25,
      unarchivedCount: 1,
    });

    const loaded = await repo.load('legacy-1');
    expect(loaded.doc.characterId).toBe('legacy-1');
  });

  it('幂等：重复调用不重复复制、不加第二个备份', async () => {
    await createLegacyFixture();
    await ensureDataRoot(root);
    const migratedCanvas = await readFile(
      path.join(root, '收藏品', '旧角色-202601010101', '画布.json'),
      'utf8',
    );

    const second = await ensureDataRoot(root);
    expect(second.writable).toBe(true);
    expect(second.migration?.migrated).toBe(false);
    expect(await fileExists(path.join(root, '角色'))).toBe(false);
    expect(await fileExists(path.join(root, '角色-v1备份-2'))).toBe(false);
    expect(
      await readFile(path.join(root, '收藏品', '旧角色-202601010101', '画布.json'), 'utf8'),
    ).toBe(migratedCanvas);
  });

  it('回滚后再跑：目标已完整时跳过复制，旧目录改名成 -2 备份', async () => {
    await createLegacyFixture();
    await ensureDataRoot(root);
    const targetMeta = await readFile(
      path.join(root, '收藏品', '旧角色-202601010101', '收藏品.json'),
      'utf8',
    );

    // 模拟用户回滚：把旧目录从备份复制回 角色/（备份保留，制造同名冲突）。
    await mkdir(path.join(root, '角色'), { recursive: true });
    await cp(
      path.join(root, '角色-v1备份', '旧角色-202601010101'),
      path.join(root, '角色', '旧角色-202601010101'),
      { recursive: true },
    );
    const second = await ensureDataRoot(root);

    expect(second.migration).toMatchObject({ migrated: true, copied: 0 });
    expect(second.migration?.backupDir).toBe('角色-v1备份-2');
    expect(await fileExists(path.join(root, '角色-v1备份-2', '旧角色-202601010101'))).toBe(true);
    expect(
      await readFile(path.join(root, '收藏品', '旧角色-202601010101', '收藏品.json'), 'utf8'),
    ).toBe(targetMeta);
  });

  it('目标目录已存在但不完整时报错中止：不覆盖、不删旧目录、不写 v3 设置', async () => {
    const fixture = await createLegacyFixture();
    const brokenTarget = path.join(root, '收藏品', fixture.folder);
    await mkdir(brokenTarget, { recursive: true });
    await writeFile(path.join(brokenTarget, '收藏品.json'), '{ broken', 'utf8');

    const result = await ensureDataRoot(root);
    expect(result.writable).toBe(false);
    expect(result.error).toContain('旧数据迁移失败');
    expect(await fileExists(path.join(root, '角色', fixture.folder, '角色.json'))).toBe(true);
    expect(await fileExists(path.join(root, '角色-v1备份'))).toBe(false);
    expect(await readFile(path.join(brokenTarget, '收藏品.json'), 'utf8')).toBe('{ broken');

    const settings = (await readJsonFile(path.join(root, '设置.json'))) as {
      schemaVersion: number;
    };
    expect(settings.schemaVersion).toBe(2);
  });
});

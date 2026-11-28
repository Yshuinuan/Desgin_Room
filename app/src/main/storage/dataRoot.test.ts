import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists, readJsonFile } from './atomic';
import {
  assertWritable,
  dataRootDirectories,
  ensureDataRoot,
  resolveDataRoot,
} from './dataRoot';
import { KindRepository } from './kindsRepo';

let root: string;

beforeEach(async () => {
  root = await createTempRoot('qws-root-');
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('数据根目录（R2、06 §8）', () => {
  it('QWS_DATA_ROOT 优先，否则用文档目录下的「奇物收藏室」', () => {
    expect(resolveDataRoot('D:/Documents', { QWS_DATA_ROOT: 'E:/自定义数据' })).toBe(
      path.resolve('E:/自定义数据'),
    );
    expect(resolveDataRoot('D:/Documents', {})).toBe(path.join('D:/Documents', '奇物收藏室'));
  });

  it('首次启动创建 v3 目录、设置.json 与品类.json；重复调用不覆盖', async () => {
    const result = await ensureDataRoot(root);
    expect(result.writable).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.warnings).toEqual([]);
    expect(result.settings).toMatchObject({
      dataVersion: 3,
      schemaVersion: 3,
      kindsVersion: 1,
    });
    expect(result.migration?.migrated).toBeFalsy();

    const second = await ensureDataRoot(root);
    expect(second.settings?.createdAt).toBe(result.settings?.createdAt);

    for (const directory of dataRootDirectories()) {
      const info = await stat(path.join(root, directory));
      expect(info.isDirectory()).toBe(true);
    }
    expect(dataRootDirectories()).toEqual([
      '收藏品',
      '词条',
      path.join('词条', '图片'),
      '导出',
    ]);
    expect(await fileExists(path.join(root, '模板'))).toBe(false);

    const kinds = await new KindRepository(root).getAll();
    expect(kinds.map((kind) => kind.id)).toEqual([
      'character',
      'scene',
      'object',
      'vehicle',
      'architecture',
    ]);
    const settings = (await readJsonFile(path.join(root, '设置.json'))) as {
      schemaVersion: number;
      kindsVersion: number;
    };
    expect(settings.schemaVersion).toBe(3);
    expect(settings.kindsVersion).toBe(1);
  });

  it('首次建品类时把旧 模板/服装.json、动作.json 合并进 character 预设，旧文件保留', async () => {
    const outfitFile = path.join(root, '模板', '服装.json');
    const actionFile = path.join(root, '模板', '动作.json');
    await mkdir(path.dirname(outfitFile), { recursive: true });
    await writeFile(
      outfitFile,
      JSON.stringify({
        kind: 'outfit',
        items: [
          { name: '自定义一览', order: 1 },
          { name: '自定义二览', order: 2 },
        ],
      }),
      'utf8',
    );
    await writeFile(
      actionFile,
      JSON.stringify({ kind: 'action', items: [{ name: '自定义动作项', order: 1 }] }),
      'utf8',
    );
    const outfitBefore = await readFile(outfitFile, 'utf8');

    const result = await ensureDataRoot(root);
    expect(result.writable).toBe(true);

    const character = await new KindRepository(root).get('character');
    expect(character?.categoryPresets.find((preset) => preset.id === 'outfit')?.checklist).toEqual([
      '自定义一览',
      '自定义二览',
    ]);
    expect(character?.categoryPresets.find((preset) => preset.id === 'action')?.checklist).toEqual([
      '自定义动作项',
    ]);
    expect(await readFile(outfitFile, 'utf8')).toBe(outfitBefore);
    expect(await fileExists(actionFile)).toBe(true);
  });

  it('设置.json 损坏时不覆盖文件，返回可读警告', async () => {
    const settingsPath = path.join(root, '设置.json');
    await writeFile(settingsPath, '{ broken', 'utf8');
    const result = await ensureDataRoot(root);

    expect(result.writable).toBe(true);
    expect(result.settings).toBeNull();
    expect(result.warnings.join(' ')).toContain('设置.json');
    expect(await readFile(settingsPath, 'utf8')).toBe('{ broken');
  });

  it('schemaVersion 高于当前版本时拒绝启动写入', async () => {
    const settingsPath = path.join(root, '设置.json');
    const future = JSON.stringify({
      dataVersion: 4,
      schemaVersion: 4,
      createdAt: new Date().toISOString(),
    });
    await writeFile(settingsPath, future, 'utf8');

    const result = await ensureDataRoot(root);
    expect(result.writable).toBe(false);
    expect(result.error).toContain('数据版本 4');
    expect(await fileExists(path.join(root, '收藏品'))).toBe(false);
    expect(await readFile(settingsPath, 'utf8')).toBe(future);
  });

  it('数据根不可创建时返回可读错误，写操作被拒绝', async () => {
    const fileRoot = path.join(root, '这是一个文件');
    await writeFile(fileRoot, 'x', 'utf8');
    const result = await ensureDataRoot(fileRoot);

    expect(result.writable).toBe(false);
    expect(result.error).toContain('数据目录不可写');
    expect(result.error).toContain(fileRoot);

    expect(() => assertWritable(false, fileRoot)).toThrowError(/已停止保存/);
    expect(assertWritable(true, fileRoot)).toBeUndefined();
  });
});

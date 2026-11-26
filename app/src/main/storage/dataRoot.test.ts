import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { readJsonFile } from './atomic';
import {
  assertWritable,
  dataRootDirectories,
  ensureDataRoot,
  resolveDataRoot,
} from './dataRoot';

let root: string;

beforeEach(async () => {
  root = await createTempRoot('qws-root-');
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('数据根目录（R2）', () => {
  it('QWS_DATA_ROOT 优先，否则用文档目录下的「奇物收藏室」', () => {
    expect(resolveDataRoot('D:/Documents', { QWS_DATA_ROOT: 'E:/自定义数据' })).toBe(
      path.resolve('E:/自定义数据'),
    );
    expect(resolveDataRoot('D:/Documents', {})).toBe(path.join('D:/Documents', '奇物收藏室'));
  });

  it('首次启动创建目录结构、设置.json 与两套模板；重复调用不覆盖', async () => {
    const result = await ensureDataRoot(root);
    expect(result.writable).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.warnings).toEqual([]);
    expect(result.settings?.dataVersion).toBe(1);
    expect(result.settings?.schemaVersion).toBe(1);

    const second = await ensureDataRoot(root);
    expect(second.settings?.createdAt).toBe(result.settings?.createdAt);

    for (const directory of dataRootDirectories()) {
      const info = await stat(path.join(root, directory));
      expect(info.isDirectory()).toBe(true);
    }
    const outfit = (await readJsonFile(path.join(root, '模板', '服装.json'))) as {
      items: unknown[];
    };
    const action = (await readJsonFile(path.join(root, '模板', '动作.json'))) as {
      items: unknown[];
    };
    expect(outfit.items).toHaveLength(10);
    expect(action.items).toHaveLength(8);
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

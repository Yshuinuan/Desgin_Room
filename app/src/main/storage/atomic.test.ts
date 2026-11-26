import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import {
  fileExists,
  readJsonFile,
  readJsonFileIfExists,
  writeJsonFile,
  writeTextFile,
} from './atomic';
import { QwsError } from './errors';

let root: string;

beforeEach(async () => {
  root = await createTempRoot('qws-atomic-');
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('原子写', () => {
  it('写入后能读回，JSON 是 2 空格缩进且带换行', async () => {
    const filePath = path.join(root, '数据.json');
    await writeJsonFile(filePath, { name: '袴', list: [1, 2] });

    const text = await readFile(filePath, 'utf8');
    expect(text).toBe('{\n  "name": "袴",\n  "list": [\n    1,\n    2\n  ]\n}\n');
    await expect(readJsonFile(filePath)).resolves.toEqual({ name: '袴', list: [1, 2] });
  });

  it('同文件并发写串行排队，最终文件是合法 JSON 且没有残留临时文件', async () => {
    const filePath = path.join(root, '并发.json');
    await Promise.all(
      Array.from({ length: 8 }, (_, index) => writeJsonFile(filePath, { index })),
    );

    const value = (await readJsonFile(filePath)) as { index: number };
    expect(value.index).toBeGreaterThanOrEqual(0);
    expect(value.index).toBeLessThan(8);

    const entries = await readdir(root);
    expect(entries.filter((entry) => entry.endsWith('.tmp'))).toHaveLength(0);
  });

  it('写一半失败不产生坏文件、不覆盖原文件', async () => {
    const filePath = path.join(root, '重要.json');
    await writeJsonFile(filePath, { version: 1 });
    const before = await readFile(filePath, 'utf8');

    await expect(
      writeJsonFile(filePath, { version: 2 }, {
        beforeCommit: () => {
          throw new Error('模拟断电');
        },
      }),
    ).rejects.toBeInstanceOf(QwsError);

    expect(await readFile(filePath, 'utf8')).toBe(before);
    await expect(readJsonFile(filePath)).resolves.toEqual({ version: 1 });
    expect((await readdir(root)).filter((entry) => entry.endsWith('.tmp'))).toHaveLength(0);
  });

  it('文本写入不会留下临时文件', async () => {
    const filePath = path.join(root, '导出.md');
    await writeTextFile(filePath, '# 报告\n');
    expect(await readFile(filePath, 'utf8')).toBe('# 报告\n');
    expect((await readdir(root)).filter((entry) => entry.endsWith('.tmp'))).toHaveLength(0);
  });
});

describe('加载', () => {
  it('损坏 JSON 返回带路径的 PARSE_ERROR，且不修改原文件', async () => {
    const filePath = path.join(root, '坏.json');
    const broken = '{ "name": "袴", ';
    await writeFile(filePath, broken, 'utf8');

    try {
      await readJsonFile(filePath);
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toBeInstanceOf(QwsError);
      const qwsError = error as QwsError;
      expect(qwsError.code).toBe('PARSE_ERROR');
      expect(qwsError.message).toContain(filePath);
      expect(qwsError.detail).toMatchObject({ path: filePath });
    }
    expect(await readFile(filePath, 'utf8')).toBe(broken);
  });

  it('文件不存在：readJsonFile 抛 NOT_FOUND，readJsonFileIfExists 返回 null', async () => {
    const filePath = path.join(root, '不存在.json');
    await expect(readJsonFile(filePath)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(readJsonFileIfExists(filePath)).resolves.toBeNull();
    expect(await fileExists(filePath)).toBe(false);
  });
});

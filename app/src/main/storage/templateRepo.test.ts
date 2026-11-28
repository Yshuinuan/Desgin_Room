import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { fileExists } from './atomic';
import { ensureDataRoot } from './dataRoot';
import { KindRepository } from './kindsRepo';
import { TemplateRepository } from './templateRepo';

let root: string;
let kinds: KindRepository;
let templates: TemplateRepository;

beforeEach(async () => {
  root = await createTempRoot('qws-template-');
  await ensureDataRoot(root);
  kinds = new KindRepository(root);
  templates = new TemplateRepository(root, kinds);
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('templates 旧 IPC 兼容（06 §8.1）', () => {
  it('读取 character 预设清单；保存写回 品类.json，不创建 模板/', async () => {
    const before = await templates.getAll();
    expect(before.find((item) => item.kind === 'outfit')?.items).toHaveLength(10);
    expect(before.find((item) => item.kind === 'action')?.items).toHaveLength(8);

    await templates.save({
      kind: 'outfit',
      items: [
        { name: '新一项', order: 1 },
        { name: '新二项', order: 2 },
      ],
    });

    const after = await templates.getAll();
    expect(after.find((item) => item.kind === 'outfit')?.items.map((item) => item.name)).toEqual([
      '新一项',
      '新二项',
    ]);
    const character = await kinds.get('character');
    expect(
      character?.categoryPresets.find((preset) => preset.id === 'outfit')?.checklist,
    ).toEqual(['新一项', '新二项']);
    expect(await fileExists(path.join(root, '模板'))).toBe(false);
  });

  it('迁移合并过的旧模板文件保留；后续保存不再改写它', async () => {
    const secondRoot = path.join(root, 'second');
    const templateFile = path.join(secondRoot, '模板', '服装.json');
    await mkdir(path.dirname(templateFile), { recursive: true });
    const legacy = JSON.stringify({
      kind: 'outfit',
      items: [
        { name: '旧一', order: 1 },
        { name: '旧二', order: 2 },
      ],
    });
    await writeFile(templateFile, legacy, 'utf8');

    await ensureDataRoot(secondRoot);
    const secondTemplates = new TemplateRepository(secondRoot, new KindRepository(secondRoot));
    expect(
      (await secondTemplates.getAll()).find((item) => item.kind === 'outfit')?.items.map(
        (item) => item.name,
      ),
    ).toEqual(['旧一', '旧二']);
    await secondTemplates.save({ kind: 'outfit', items: [{ name: '新一', order: 1 }] });
    expect(await readFile(templateFile, 'utf8')).toBe(legacy);
  });
});

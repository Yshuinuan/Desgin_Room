import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checklistFromTemplate, defaultTemplate } from '../../shared/templates';
import type { CanvasDoc, Category, Container } from '../../shared/types';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { CharacterRepository } from './characterRepo';
import { ensureDataRoot } from './dataRoot';
import { QwsError } from './errors';

let root: string;
let repo: CharacterRepository;

beforeEach(async () => {
  root = await createTempRoot('qws-character-');
  await ensureDataRoot(root);
  repo = new CharacterRepository(root);
});

afterEach(async () => {
  await removeTempRoot(root);
});

function outfitCategory(id = 'cat-1', checked = 7): Category {
  const items = checklistFromTemplate(defaultTemplate('outfit'));
  return {
    id,
    kind: 'outfit',
    kindId: 'outfit',
    name: `服装-${id}`,
    typeLabel: '古装',
    aliases: [],
    sourceNote: '',
    note: '',
    order: 1,
    disabled: false,
    checklist: items.map((item, index) => ({ ...item, checked: index < checked })),
  };
}

function actionCategory(id = 'cat-2', checked = 3): Category {
  const items = checklistFromTemplate(defaultTemplate('action'));
  return {
    id,
    kind: 'action',
    kindId: 'action',
    name: `动作-${id}`,
    typeLabel: '战斗',
    aliases: [],
    sourceNote: '',
    note: '',
    order: 2,
    disabled: false,
    checklist: items.map((item, index) => ({ ...item, checked: index < checked })),
  };
}

function rectContainer(id: string, categoryId: string | null, elementIds: string[]): Container {
  return {
    id,
    title: `容器-${id}`,
    categoryId,
    note: '',
    colorIndex: 0,
    order: 1,
    shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
    elementIds,
  };
}

function docOf(categories: Category[], containers: Container[]): CanvasDoc {
  return {
    characterId: 'placeholder',
    categories,
    containers,
    elements: [],
  };
}

describe('收藏品目录与文件', () => {
  it('新建收藏品生成可读目录名，含 收藏品.json / 画布.json / 图片/，并按品类预置类别', async () => {
    const bundle = await repo.create({ name: '巫女/测试:*?' });
    const folder = await repo.findFolder(bundle.meta.id);

    expect(folder).toBeTruthy();
    expect(folder).toMatch(/^巫女 测试-\d{12}$/);
    expect(folder).not.toMatch(/[\\/:*?"<>|]/);
    expect(bundle.meta.kindId).toBe('character');
    expect(bundle.doc.categories.map((category) => category.kindId)).toEqual(['outfit', 'action']);
    expect(bundle.doc.categories.map((category) => category.name)).toEqual(['服装套', '动作条目']);
    expect(bundle.doc.categories[0].checklist).toHaveLength(10);
    expect(bundle.doc.categories[1].checklist).toHaveLength(8);

    const folderPath = path.join(root, '收藏品', folder as string);
    expect(await readFile(path.join(folderPath, '收藏品.json'), 'utf8')).toContain(bundle.meta.id);
    expect(await readFile(path.join(folderPath, '画布.json'), 'utf8')).toContain(bundle.meta.id);
    expect(await readdir(path.join(folderPath, '图片'))).toEqual([]);
  });

  it('按品类创建：场景只有 1 个预设类别，列表可按 kindId 过滤', async () => {
    const character = await repo.create({ name: '角色甲', kindId: 'character' });
    const scene = await repo.create({ name: '场景甲', kindId: 'scene' });

    expect(scene.meta.kindId).toBe('scene');
    expect(scene.doc.categories).toHaveLength(1);
    expect(scene.doc.categories[0]).toMatchObject({
      kindId: 'sceneMain',
      name: '场景拆解',
      kind: 'outfit',
    });
    expect(scene.doc.categories[0].checklist).toHaveLength(8);

    const scenes = await repo.list('scene');
    expect(scenes.map((item) => item.id)).toEqual([scene.meta.id]);
    expect(scenes[0]).toMatchObject({ kindId: 'scene', kindName: '场景' });
    expect(await repo.countByKind('scene')).toBe(1);
    expect(await repo.countByKind('character')).toBe(1);
    const all = await repo.list();
    expect(all.map((item) => item.id).sort()).toEqual(
      [character.meta.id, scene.meta.id].sort(),
    );

    await expect(repo.create({ name: '未知', kindId: 'no-such-kind' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('同分钟重名追加 -2、-3；名字最长 40 字', async () => {
    const longName = '很长的角色名'.repeat(20);
    const first = await repo.create({ name: longName });
    const second = await repo.create({ name: longName });

    const firstFolder = (await repo.findFolder(first.meta.id)) as string;
    const secondFolder = (await repo.findFolder(second.meta.id)) as string;
    expect(firstFolder).not.toBe(secondFolder);
    expect(secondFolder.endsWith('-2')).toBe(true);
    const base = firstFolder.replace(/-\d{12}.*$/, '');
    expect(Array.from(base)).toHaveLength(40);
  });

  it('改名不改文件夹（目录名只负责可读性）', async () => {
    const bundle = await repo.create({ name: '原名' });
    const folderBefore = await repo.findFolder(bundle.meta.id);
    await repo.save(bundle.meta.id, {
      meta: { ...bundle.meta, name: '新名字' },
      doc: bundle.doc,
    });
    expect(await repo.findFolder(bundle.meta.id)).toBe(folderBefore);
    const loaded = await repo.load(bundle.meta.id);
    expect(loaded.meta.name).toBe('新名字');
  });

  it('重复 id 创建被拒绝', async () => {
    const bundle = await repo.create({ name: '角色' }, { id: 'fixed-id-1' });
    expect(bundle.meta.id).toBe('fixed-id-1');
    await expect(repo.create({ name: '另一个' }, { id: 'fixed-id-1' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('删除收藏品会删掉整个目录，词条不受影响', async () => {
    const bundle = await repo.create({ name: '要删除的角色' });
    const folder = (await repo.findFolder(bundle.meta.id)) as string;
    await repo.remove(bundle.meta.id);
    await expect(repo.load(bundle.meta.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      readFile(path.join(root, '收藏品', folder, '收藏品.json'), 'utf8'),
    ).rejects.toThrow();
  });
});

describe('保存校验（R5）', () => {
  it('categoryId 引用断裂时拒绝写入，原文件不变', async () => {
    const bundle = await repo.create({ name: '校验角色' });
    const before = await readFile(
      path.join(root, '收藏品', (await repo.findFolder(bundle.meta.id)) as string, '画布.json'),
      'utf8',
    );

    const doc = docOf([outfitCategory()], [rectContainer('c1', 'missing-cat', [])]);
    doc.characterId = bundle.meta.id;
    await expect(
      repo.save(bundle.meta.id, { meta: bundle.meta, doc }),
    ).rejects.toBeInstanceOf(QwsError);

    const after = await readFile(
      path.join(root, '收藏品', (await repo.findFolder(bundle.meta.id)) as string, '画布.json'),
      'utf8',
    );
    expect(after).toBe(before);
  });

  it('元素 id 重复、箭头绑定悬空都会被拒绝', async () => {
    const bundle = await repo.create({ name: '校验角色 2' });
    const doc = docOf(
      [outfitCategory()],
      [rectContainer('c1', 'cat-1', ['e1', 'e1'])],
    );
    doc.characterId = bundle.meta.id;
    await expect(repo.save(bundle.meta.id, { meta: bundle.meta, doc })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    const doc2: CanvasDoc = {
      characterId: bundle.meta.id,
      categories: [outfitCategory()],
      containers: [],
      elements: [
        {
          id: 'arrow-1',
          type: 'arrow',
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          z: 1,
          start: { x: 0, y: 0 },
          end: { x: 10, y: 10 },
          label: '',
          startElementId: 'missing-element',
          endElementId: null,
        },
      ],
    };
    await expect(
      repo.save(bundle.meta.id, { meta: bundle.meta, doc: doc2 }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('损坏数据', () => {
  it('画布.json 损坏时加载报错并带路径，不覆盖原文件', async () => {
    const bundle = await repo.create({ name: '坏数据角色' });
    const folder = (await repo.findFolder(bundle.meta.id)) as string;
    const canvasPath = path.join(root, '收藏品', folder, '画布.json');
    const broken = '{ "characterId": "x", ';
    await writeFile(canvasPath, broken, 'utf8');

    try {
      await repo.load(bundle.meta.id);
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toBeInstanceOf(QwsError);
      expect((error as QwsError).code).toBe('PARSE_ERROR');
      expect((error as QwsError).message).toContain(canvasPath);
    }
    expect(await readFile(canvasPath, 'utf8')).toBe(broken);
  });

  it('list 跳过坏目录，listFailures 返回失败项且不覆盖原文件（R5）', async () => {
    const good = await repo.create({ name: '正常角色' });
    const bad = await repo.create({ name: '坏角色' });
    const badFolder = (await repo.findFolder(bad.meta.id)) as string;
    const badPath = path.join(root, '收藏品', badFolder, '收藏品.json');
    const broken = '{ 这不是 JSON';
    await writeFile(badPath, broken, 'utf8');

    const summaries = await repo.list();
    expect(summaries.map((summary) => summary.id)).toEqual([good.meta.id]);

    const failures = await repo.listFailures();
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({
      folder: badFolder,
      path: path.join(root, '收藏品', badFolder),
    });
    expect(failures[0].message).toContain('收藏品.json');
    // 只读：失败扫描不能改坏文件。
    expect(await readFile(badPath, 'utf8')).toBe(broken);
    // 首页「重试」先 list 再 listFailures：复用同一轮扫描结果。
    expect(await repo.listFailures()).toHaveLength(1);
  });

  it('resolveFolder 只接受单段目录名，拒绝路径穿越（R5）', () => {
    expect(repo.resolveFolder('某角色-202601010000')).toBe(
      path.join(root, '收藏品', '某角色-202601010000'),
    );
    for (const bad of ['', '  ', '.', '..', '../外面', 'a/b', 'a\\b', 'C:\\Windows', 'a:b', '..\\..']) {
      expect(repo.resolveFolder(bad), `应拒绝 ${JSON.stringify(bad)}`).toBeNull();
    }
  });
});

describe('容器层级（07 §3，P0c 只做类型/校验/保存）', () => {
  async function saveWithContainers(containers: Container[]): Promise<void> {
    const bundle = await repo.create({ name: '层级测试' });
    const doc: CanvasDoc = {
      characterId: bundle.meta.id,
      categories: [outfitCategory(), actionCategory()],
      containers,
      elements: [],
    };
    await repo.save(bundle.meta.id, { meta: bundle.meta, doc });
  }

  function container(
    id: string,
    categoryId: string,
    parentId: string | null | undefined,
    title = id,
  ): Container {
    return {
      id,
      title,
      categoryId,
      parentId,
      note: '',
      colorIndex: 0,
      order: 1,
      shape: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
      elementIds: [],
    };
  }

  it('允许两层并原样保存；缺省 parentId 读取为 null', async () => {
    const bundle = await repo.create({ name: '层级合法' });
    const doc: CanvasDoc = {
      characterId: bundle.meta.id,
      categories: [outfitCategory()],
      containers: [container('parent', 'cat-1', null), container('child', 'cat-1', 'parent')],
      elements: [],
    };
    await repo.save(bundle.meta.id, { meta: bundle.meta, doc });
    const loaded = await repo.load(bundle.meta.id);
    expect(loaded.doc.containers.map((item) => item.parentId)).toEqual([null, 'parent']);

    const legacyDoc: CanvasDoc = {
      characterId: bundle.meta.id,
      categories: [outfitCategory()],
      containers: [
        {
          ...container('legacy-top', 'cat-1', undefined),
        },
      ],
      elements: [],
    };
    await repo.save(bundle.meta.id, { meta: bundle.meta, doc: legacyDoc });
    expect((await repo.load(bundle.meta.id)).doc.containers[0].parentId).toBeNull();
  });

  it('拒绝三层 / 自指 / 跨类别 / 父容器不存在 / 父子重名', async () => {
    const cases: Container[][] = [
      [
        container('c1', 'cat-1', null),
        container('c2', 'cat-1', 'c1'),
        container('c3', 'cat-1', 'c2'),
      ],
      [container('c1', 'cat-1', 'c1')],
      [container('c1', 'cat-1', 'c2'), container('c2', 'cat-1', 'c1')],
      [container('c1', 'cat-1', null), container('c2', 'cat-2', 'c1')],
      [container('c1', 'cat-1', 'missing')],
      [container('c1', 'cat-1', null, '同名'), container('c2', 'cat-1', 'c1', '同名')],
    ];
    for (const containers of cases) {
      await expect(saveWithContainers(containers)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
  });

  it('Category.kindId 必须是所属品类的预设；场景类别用 sceneMain', async () => {
    const character = await repo.create({ name: '类别校验' });
    const badDoc: CanvasDoc = {
      characterId: character.meta.id,
      categories: [{ ...outfitCategory(), kindId: 'sceneMain' }],
      containers: [],
      elements: [],
    };
    await expect(
      repo.save(character.meta.id, { meta: character.meta, doc: badDoc }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const scene = await repo.create({ name: '场景类别', kindId: 'scene' });
    const sceneDoc: CanvasDoc = {
      characterId: scene.meta.id,
      categories: [
        {
          ...outfitCategory('scene-cat'),
          kindId: 'sceneMain',
          name: '场景拆解',
        },
      ],
      containers: [],
      elements: [],
    };
    await repo.save(scene.meta.id, { meta: scene.meta, doc: sceneDoc });
    expect((await repo.load(scene.meta.id)).doc.categories[0].kindId).toBe('sceneMain');

    // 建好后不能改品类（kindId 锁死）。
    await expect(
      repo.save(scene.meta.id, {
        meta: { ...scene.meta, kindId: 'character' },
        doc: { ...scene.doc, categories: [] },
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('角色摘要', () => {
  it('服装 / 动作 / 类别 / 总进度 / 未归档数正确', async () => {
    const bundle = await repo.create({ name: '摘要角色' });
    const element = {
      id: 'img-1',
      type: 'image' as const,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      z: 1,
      fileName: 'a.png',
      originalName: 'a.png',
      pixelWidth: 100,
      pixelHeight: 100,
      byteSize: 10,
    };
    const orphan = { ...element, id: 'img-2', x: 300 };
    const doc: CanvasDoc = {
      characterId: bundle.meta.id,
      categories: [outfitCategory(), actionCategory()],
      containers: [rectContainer('c1', 'cat-1', ['img-1'])],
      elements: [element, orphan],
    };
    await repo.save(bundle.meta.id, { meta: bundle.meta, doc });

    const summaries = await repo.list();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      id: bundle.meta.id,
      outfitCount: 1,
      actionCount: 1,
      categoryCount: 2,
      elementCount: 2,
      unarchivedCount: 1,
      progress: 53,
      coverElementId: 'img-1',
    });
    expect(summaries[0].coverUrl).toBe(`qws://character/${bundle.meta.id}/a.png`);
  });
});

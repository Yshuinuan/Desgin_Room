import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { writeJsonFile } from './atomic';
import { CharacterRepository } from './characterRepo';
import { KindRepository } from './kindsRepo';

let root: string;
let repo: KindRepository;

beforeEach(async () => {
  root = await createTempRoot('qws-kinds-');
  repo = new KindRepository(root);
  await repo.ensureDefaults();
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('内置品类（06 §4/§5）', () => {
  it('五类齐全，预设类别/清单/词条类型/AI 提示词正确', async () => {
    const kinds = await repo.getAll();
    expect(kinds.map((kind) => kind.id)).toEqual([
      'character',
      'scene',
      'object',
      'vehicle',
      'architecture',
    ]);
    expect(kinds.every((kind) => kind.builtIn)).toBe(true);
    expect(kinds.map((kind) => kind.structure)).toEqual([
      'strict',
      'loose',
      'loose',
      'loose',
      'loose',
    ]);

    const character = kinds.find((kind) => kind.id === 'character');
    expect(character?.categoryPresets).toHaveLength(2);
    expect(character?.categoryPresets.map((preset) => preset.id)).toEqual(['outfit', 'action']);
    expect(character?.categoryPresets[0].checklist).toHaveLength(10);
    expect(character?.categoryPresets[1].checklist).toHaveLength(8);
    expect(character?.termKinds.map((item) => item.id)).toEqual([
      'garmentPart',
      'outfitSet',
      'action',
      'material',
      'pattern',
      'other',
    ]);

    const expected = [
      ['scene', 'sceneMain', '场景拆解', 8],
      ['object', 'objectMain', '物品拆解', 7],
      ['vehicle', 'vehicleMain', '载具拆解', 8],
      ['architecture', 'architectureMain', '建筑拆解', 8],
    ] as const;
    for (const [kindId, presetId, name, length] of expected) {
      const kind = kinds.find((item) => item.id === kindId);
      expect(kind?.categoryPresets).toHaveLength(1);
      expect(kind?.categoryPresets[0]).toMatchObject({ id: presetId, name });
      expect(kind?.categoryPresets[0].checklist).toHaveLength(length);
    }

    const scene = kinds.find((kind) => kind.id === 'scene');
    expect(scene?.termKinds.map((item) => item.id)).toContain('scene.structure');
    expect(scene?.termKinds.map((item) => item.id)).toContain('scene.other');
    const architecture = kinds.find((kind) => kind.id === 'architecture');
    expect(architecture?.termKinds.map((item) => item.id)).toContain('architecture.openings');
  });

  it('内置提示词包含 05 §5.2 的八条约束与该品类 termKinds', async () => {
    const kinds = await repo.getAll();
    for (const kind of kinds) {
      expect(kind.aiPrompt).toContain('只输出 JSON');
      expect(kind.aiPrompt).toContain('结构固定为');
      expect(kind.aiPrompt).toContain('name');
      expect(kind.aiPrompt).toContain('bbox = [x, y, w, h]');
      expect(kind.aiPrompt).toContain('一张图给 5–20 条');
      expect(kind.aiPrompt).toContain('不确定就给低 confidence');
      for (const option of kind.termKinds) {
        expect(kind.aiPrompt).toContain(option.id);
      }
      expect(kind.promptVersion).toBe(1);
    }
    const scene = kinds.find((kind) => kind.id === 'scene');
    expect(scene?.aiPrompt).toContain('建筑构件');
    expect(scene?.aiPrompt).toContain('不要标人物');
  });

  it('ensureDefaults 幂等，不覆盖已有自定义品类', async () => {
    const custom = await repo.create({ name: '生物' });
    await repo.ensureDefaults();
    const kinds = await repo.getAll();
    expect(kinds.some((kind) => kind.id === custom.id)).toBe(true);
    expect(kinds).toHaveLength(6);
  });
});

describe('自定义品类 CRUD（06 §5.5、§9）', () => {
  it('创建：loose、main 类别、5 个通用词条类型、空清单、空提示词', async () => {
    const custom = await repo.create({ name: '生物' });
    expect(custom.id).toMatch(/^kind-[0-9a-z]{8}$/);
    expect(custom).toMatchObject({ name: '生物', structure: 'loose', builtIn: false, promptVersion: 1 });
    expect(custom.categoryPresets).toHaveLength(1);
    expect(custom.categoryPresets[0]).toMatchObject({ id: 'main', name: '生物拆解', checklist: [] });
    expect(custom.termKinds.map((item) => item.id)).toEqual([
      `${custom.id}.part`,
      `${custom.id}.structure`,
      `${custom.id}.craft`,
      `${custom.id}.motif`,
      `${custom.id}.other`,
    ]);
    expect(custom.aiPrompt).toBe('');
  });

  it('品类名必填、全局唯一（NFKC/trim/小写）', async () => {
    await repo.create({ name: '生物' });
    await expect(repo.create({ name: '  生物  ' })).rejects.toMatchObject({
      code: 'DUPLICATE_NAME',
    });
    await expect(repo.create({ name: '   ' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(repo.create({ name: 'ｂｉｏ' })).resolves.toBeTruthy();
  });

  it('更新：名称可改、id 锁死、结构不可改、提示词变化自动 +1', async () => {
    const scene = await repo.get('scene');
    const updated = await repo.update({ id: 'scene', name: '外景' });
    expect(updated.id).toBe('scene');
    expect(updated.name).toBe('外景');
    expect(updated.structure).toBe('loose');
    expect(updated.builtIn).toBe(true);
    expect(updated.promptVersion).toBe(scene?.promptVersion);

    const prompted = await repo.update({ id: 'scene', aiPrompt: '新的场景提示词' });
    expect(prompted.aiPrompt).toBe('新的场景提示词');
    expect(prompted.promptVersion).toBe((scene?.promptVersion ?? 1) + 1);

    // 提示词不变时版本不回退。
    const same = await repo.update({ id: 'scene', promptVersion: 1 });
    expect(same.promptVersion).toBe(prompted.promptVersion);

    await expect(repo.update({ id: 'no-such', name: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('不能删除已被类别引用的预设类别；不能重复词条类型 id', async () => {
    const scene = await repo.get('scene');
    await expect(
      repo.update({
        id: 'scene',
        categoryPresets: [{ id: 'other', name: '别的', checklist: [] }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await expect(
      repo.update({
        id: 'scene',
        termKinds: [...(scene?.termKinds ?? []), { id: 'object.part', label: '重复' }],
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE_NAME' });
  });

  it('内置不可删；有收藏品的自定义品类禁删；空品类可删', async () => {
    await expect(repo.remove('character')).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    const custom = await repo.create({ name: '生物' });
    await expect(repo.remove(custom.id, 2)).rejects.toMatchObject({
      code: 'IN_USE',
      detail: { kindId: custom.id, count: 2 },
    });
    await expect(repo.remove(custom.id, 0)).resolves.toBeUndefined();
    expect((await repo.getAll()).some((kind) => kind.id === custom.id)).toBe(false);
  });

  it('删除保护与收藏品联动：有收藏品时禁止，删完收藏品后可删', async () => {
    const custom = await repo.create({ name: '生物联动' });
    const characters = new CharacterRepository(root, repo);
    const bundle = await characters.create({ name: '生物样本', kindId: custom.id });
    expect(await characters.countByKind(custom.id)).toBe(1);
    await expect(repo.remove(custom.id, await characters.countByKind(custom.id))).rejects.toMatchObject({
      code: 'IN_USE',
    });
    await characters.remove(bundle.meta.id);
    await expect(repo.remove(custom.id, await characters.countByKind(custom.id))).resolves.toBeUndefined();
  });

  it('品类.json 缺少内置品类时拒绝加载', async () => {
    const kinds = await repo.getAll();
    await writeJsonFile(repo.path, {
      version: 1,
      kinds: kinds.filter((kind) => kind.id !== 'scene'),
    });
    await expect(repo.getAll()).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

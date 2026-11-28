import { describe, expect, it } from 'vitest';

import type { KindConfig } from '../../../shared/types';
import {
  addPresetDraft,
  addTermKindDraft,
  canDeleteKind,
  countCollectionsByKind,
  draftHasChanges,
  draftToUpdate,
  duplicateKindNameHint,
  formatKindMeta,
  kindDeleteMessage,
  kindToDraft,
  moveItem,
  removePresetDraft,
  removeTermKindDraft,
  removeItem,
  validateKindDraft,
  validateNewKindName,
} from './kindsModel';

function makeKind(patch: Partial<KindConfig> = {}): KindConfig {
  const base: KindConfig = {
    id: 'scene',
    name: '场景',
    structure: 'loose',
    builtIn: true,
    categoryPresets: [
      { id: 'sceneMain', name: '场景拆解', checklist: ['构图与镜头', '光源与色调'] },
    ],
    termKinds: [
      { id: 'scene.structure', label: '建筑构件' },
      { id: 'scene.other', label: '其他' },
    ],
    aiPrompt: '分析这张图片……',
    promptVersion: 3,
  };
  return { ...base, ...patch };
}

describe('品类草稿 ↔ 保存入参（R4、AC7）', () => {
  it('kindToDraft 深拷贝，改草稿不影响原始配置', () => {
    const kind = makeKind();
    const draft = kindToDraft(kind);
    draft.name = '改过的场景';
    draft.categoryPresets[0].checklist.push('新条目');
    draft.promptVersion = 99;
    expect(kind.name).toBe('场景');
    expect(kind.categoryPresets[0].checklist).toEqual(['构图与镜头', '光源与色调']);
    expect(kind.promptVersion).toBe(3);
  });

  it('draftToUpdate 只发送允许修改的字段：不带 promptVersion / builtIn / structure', () => {
    const kind = makeKind();
    const update = draftToUpdate(kindToDraft(kind));
    expect(Object.keys(update).sort()).toEqual([
      'aiPrompt',
      'categoryPresets',
      'id',
      'name',
      'termKinds',
    ]);
    expect('promptVersion' in update).toBe(false);
    expect('builtIn' in update).toBe(false);
    expect('structure' in update).toBe(false);
    expect(update.id).toBe('scene');
  });

  it('保存前 trim 名称 / 清单，空清单项被丢掉；预设 id 原样保留', () => {
    const draft = kindToDraft(makeKind());
    draft.name = '  场景  ';
    draft.categoryPresets[0].name = '  场景拆解  ';
    draft.categoryPresets[0].checklist = ['  构图与镜头  ', '   ', '光源'];
    draft.termKinds[0].label = '  建筑构件  ';
    const update = draftToUpdate(draft);
    expect(update.name).toBe('场景');
    expect(update.categoryPresets?.[0]).toEqual({
      id: 'sceneMain',
      name: '场景拆解',
      checklist: ['构图与镜头', '光源'],
    });
    expect(update.termKinds?.[0]).toEqual({ id: 'scene.structure', label: '建筑构件' });
  });
});

describe('品类草稿校验（R4、AC7）', () => {
  it('合法草稿没有错误', () => {
    expect(validateKindDraft(kindToDraft(makeKind()), makeKind())).toEqual([]);
  });

  it('名称必填 / 预设与词条类型至少各 1 个', () => {
    const draft = kindToDraft(makeKind());
    draft.name = '   ';
    draft.categoryPresets = [];
    draft.termKinds = [];
    expect(validateKindDraft(draft)).toEqual([
      '品类名不能为空且不超过 40 字',
      '至少需要 1 个预设类别',
      '至少需要 1 个词条类型',
    ]);
  });

  it('预设类别名称必填且不可重名', () => {
    const draft = kindToDraft(makeKind());
    draft.categoryPresets = [
      { id: 'a', name: ' ', checklist: [], isNew: false },
      { id: 'b', name: '拆解', checklist: [], isNew: true },
      { id: 'c', name: ' 拆解 ', checklist: [], isNew: true },
    ];
    expect(validateKindDraft(draft)).toEqual([
      '预设类别名称不能为空',
      '预设类别重名：拆解',
    ]);
  });

  it('已有预设 id 不允许被删除（新建的预设可以删）', () => {
    const original = makeKind();
    const draft = kindToDraft(original);
    draft.categoryPresets = [addPresetDraft()];
    expect(validateKindDraft(draft, original)).toEqual(['不能删除已有预设类别：场景拆解']);
  });

  it('词条类型 id 必填 / 唯一，label 必填', () => {
    const draft = kindToDraft(makeKind());
    draft.termKinds = [
      { id: 'scene.structure', label: '建筑构件', isNew: false },
      { id: 'scene.structure', label: '重复 id', isNew: true },
      { id: '', label: '空 id', isNew: true },
      { id: 'scene.x', label: ' ', isNew: true },
    ];
    expect(validateKindDraft(draft)).toEqual([
      '词条类型 id 重复：scene.structure',
      '词条类型 id 不能为空',
      '词条类型缺少显示名：scene.x',
    ]);
  });
});

describe('品类重名与脏检查', () => {
  const kinds = [makeKind(), makeKind({ id: 'object', name: '物品', builtIn: true })];

  it('重名提示做 NFKC / 大小写归一；编辑自己不算重名', () => {
    expect(duplicateKindNameHint(kinds, ' 场景 ')).toBe('已有同名品类，请换一个名字');
    expect(duplicateKindNameHint(kinds, 'ＳＣＥＮＥ', 'scene')).toBeNull();
    expect(duplicateKindNameHint(kinds, '生物')).toBeNull();
    expect(duplicateKindNameHint(kinds, '  ')).toBeNull();
  });

  it('draftHasChanges 能看出未保存修改', () => {
    const original = makeKind();
    const draft = kindToDraft(original);
    expect(draftHasChanges(draft, original)).toBe(false);
    draft.aiPrompt = '新提示词';
    expect(draftHasChanges(draft, original)).toBe(true);
    draft.aiPrompt = original.aiPrompt;
    draft.termKinds.push({ id: 'scene.light', label: '光效', isNew: true });
    expect(draftHasChanges(draft, original)).toBe(true);
  });
});

describe('列表编辑助手', () => {
  it('moveItem 上移 / 下移，越界不变', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
    expect(removeItem(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
    expect(removeItem(['a'], 5)).toEqual(['a']);
  });

  it('新增预设/词条类型生成唯一 id；预设只能删新建的', () => {
    const draft = kindToDraft(makeKind());
    const preset = addPresetDraft();
    expect(preset.isNew).toBe(true);
    expect(preset.checklist).toEqual([]);
    draft.categoryPresets.push(preset);
    expect(removePresetDraft(draft, 0)).toBe(draft); // 已有预设不能删
    const removed = removePresetDraft(draft, 1);
    expect(removed.categoryPresets).toHaveLength(1);

    const first = addTermKindDraft(draft);
    expect(first.id.startsWith('scene.custom')).toBe(true);
    expect(draft.termKinds.some((option) => option.id === first.id)).toBe(false);
    draft.termKinds.push(first);
    const second = addTermKindDraft(draft);
    expect(second.id).not.toBe(first.id);
    expect(removeTermKindDraft(draft, 2).termKinds).toHaveLength(2);
  });
});

describe('收藏品数量与删除保护（AC8）', () => {
  const collections = [
    { kindId: 'character' },
    { kindId: 'character' },
    { kindId: 'scene' },
    { kindId: undefined },
    { kindId: 'kind-custom' },
  ];

  it('按 kindId 统计，旧数据缺省记到 character', () => {
    expect(countCollectionsByKind(collections)).toEqual({
      character: 3,
      scene: 1,
      'kind-custom': 1,
    });
  });

  it('内置不可删；有收藏品禁删；空自定义可删', () => {
    expect(canDeleteKind({ builtIn: true }, 0)).toBe(false);
    expect(canDeleteKind({ builtIn: false }, 2)).toBe(false);
    expect(canDeleteKind({ builtIn: false }, 0)).toBe(true);
    expect(kindDeleteMessage({ name: '场景', builtIn: true }, 0)).toBe('内置品类不能删除');
    expect(kindDeleteMessage({ name: '生物', builtIn: false }, 2)).toContain(
      '还有 2 个收藏品，不能删除',
    );
    expect(kindDeleteMessage({ name: '生物', builtIn: false }, 0)).toContain('只移除品类配置');
  });

  it('列表行摘要与新建品类名称校验', () => {
    expect(formatKindMeta(makeKind(), 4)).toBe(
      '结构 loose · 类别预设 1 · 词条类型 2 · 收藏品 4',
    );
    expect(validateNewKindName('')).toBe('品类名不能为空');
    expect(validateNewKindName('   ')).toBe('品类名不能为空');
    expect(validateNewKindName('生物')).toBeNull();
    expect(validateNewKindName('字'.repeat(41))).toBe('品类名不能超过 40 字');
  });
});

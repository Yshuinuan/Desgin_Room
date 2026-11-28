import { describe, expect, it } from 'vitest';

import {
  categoryKindId,
  createBuiltinKinds,
  createCustomKind,
  defaultKindsConfig,
  defaultKindName,
  legacyCategoryKind,
  normalizeKindName,
  resolveKindPrompt,
  termKindLabel,
} from './kinds';

describe('品类纯助手', () => {
  it('内置配置每次返回新对象，修改不污染下一次', () => {
    const first = createBuiltinKinds();
    first[0].categoryPresets[0].checklist.push('被改坏');
    const second = createBuiltinKinds();
    expect(second[0].categoryPresets[0].checklist).not.toContain('被改坏');
    expect(defaultKindsConfig().version).toBe(1);
  });

  it('旧 Category.kind 占位与 kindId 读取', () => {
    expect(legacyCategoryKind('character', 'action')).toBe('action');
    expect(legacyCategoryKind('character', 'outfit')).toBe('outfit');
    expect(legacyCategoryKind('scene', 'sceneMain')).toBe('outfit');
    expect(categoryKindId({ kind: 'action', kindId: 'action' })).toBe('action');
    expect(categoryKindId({ kind: 'outfit' })).toBe('outfit');
  });

  it('自定义品类空提示词走通用兜底，且带 type/bbox 约束', () => {
    const custom = createCustomKind('生物', 'kind-test1');
    const prompt = resolveKindPrompt(custom);
    expect(prompt).toContain('识别这张图里可以拆解的结构要素');
    expect(prompt).toContain('kind-test1.part');
    expect(prompt).toContain('只输出 JSON');
    expect(prompt).toContain('bbox = [x, y, w, h]');
    expect(custom.categoryPresets[0].name).toBe('生物拆解');
  });

  it('词条类型显示回退：配置 → 旧六值 → 其他；品类名归一', () => {
    expect(termKindLabel('garmentPart')).toBe('服装部件');
    expect(termKindLabel('scene.lighting', createBuiltinKinds())).toBe('光效');
    expect(termKindLabel('unknown-kind')).toBe('其他');
    expect(normalizeKindName('  场景 ')).toBe('场景');
    expect(defaultKindName('scene')).toBe('场景');
    expect(defaultKindName('kind-x')).toBe('kind-x');
  });
});

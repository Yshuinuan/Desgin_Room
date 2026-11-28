/**
 * 设置页「品类管理」纯逻辑（06 §3.2、§5.5、§9；P4c R4/AC7/AC8）。
 *
 * 约束：
 * - 不读盘、不依赖 React；页面与单测共用；
 * - `kindId` / `structure` / `builtIn` 建后锁死，编辑 payload 只含 UpdateKindInput 允许的字段；
 * - 预设类别的**已有 id 不能删**（主进程也会拒绝）；只允许改名 / 改清单 / 追加；
 * - `promptVersion` 不手动传：`kinds.update` 检测提示词变化后自动 +1。
 */

import { createId } from '../../../shared/ids';
import { isValidKindName, isValidTermKindId, normalizeKindName } from '../../../shared/kinds';
import type { UpdateKindInput } from '../../../shared/ipc';
import type { CharacterSummary, KindConfig } from '../../../shared/types';

export interface PresetDraft {
  id: string;
  name: string;
  checklist: string[];
  /** 本次编辑中新追加的预设（可以删掉；已存在的预设 id 不允许删）。 */
  isNew: boolean;
}

export interface TermKindDraft {
  id: string;
  label: string;
  isNew: boolean;
}

export interface KindDraft {
  id: string;
  name: string;
  structure: KindConfig['structure'];
  builtIn: boolean;
  categoryPresets: PresetDraft[];
  termKinds: TermKindDraft[];
  aiPrompt: string;
  promptVersion: number;
}

/** 品类配置 → 可编辑草稿（深拷贝，避免直接改加载数据）。 */
export function kindToDraft(kind: KindConfig): KindDraft {
  return {
    id: kind.id,
    name: kind.name,
    structure: kind.structure,
    builtIn: kind.builtIn,
    categoryPresets: kind.categoryPresets.map((preset) => ({
      id: preset.id,
      name: preset.name,
      checklist: [...preset.checklist],
      isNew: false,
    })),
    termKinds: kind.termKinds.map((option) => ({ ...option, isNew: false })),
    aiPrompt: kind.aiPrompt,
    promptVersion: kind.promptVersion,
  };
}

/** 草稿 → `kinds.update` 入参：只发送允许修改的字段，不带 promptVersion / builtIn / structure。 */
export function draftToUpdate(draft: KindDraft): UpdateKindInput {
  return {
    id: draft.id,
    name: draft.name.trim(),
    categoryPresets: draft.categoryPresets.map((preset) => ({
      id: preset.id,
      name: preset.name.trim(),
      checklist: preset.checklist.map((item) => item.trim()).filter((item) => item.length > 0),
    })),
    termKinds: draft.termKinds.map((option) => ({
      id: option.id.trim(),
      label: option.label.trim(),
    })),
    aiPrompt: draft.aiPrompt,
  };
}

/** 校验草稿；原品类用于检查「已有预设 id 是否被删」。返回可读错误列表（空数组 = 通过）。 */
export function validateKindDraft(draft: KindDraft, original?: KindConfig): string[] {
  const errors: string[] = [];
  if (!isValidKindName(draft.name)) errors.push('品类名不能为空且不超过 40 字');

  if (draft.categoryPresets.length === 0) errors.push('至少需要 1 个预设类别');
  const presetNames = new Set<string>();
  for (const preset of draft.categoryPresets) {
    if (!preset.name.trim()) {
      errors.push('预设类别名称不能为空');
      continue;
    }
    const key = normalizeKindName(preset.name);
    if (presetNames.has(key)) errors.push(`预设类别重名：${preset.name.trim()}`);
    presetNames.add(key);
  }

  if (original) {
    const kept = new Set(draft.categoryPresets.map((preset) => preset.id));
    const removed = original.categoryPresets
      .filter((preset) => !kept.has(preset.id))
      .map((preset) => preset.name);
    if (removed.length > 0) errors.push(`不能删除已有预设类别：${removed.join(' / ')}`);
  }

  if (draft.termKinds.length === 0) errors.push('至少需要 1 个词条类型');
  const termIds = new Set<string>();
  for (const option of draft.termKinds) {
    const id = option.id.trim();
    if (!isValidTermKindId(id)) {
      errors.push('词条类型 id 不能为空');
      continue;
    }
    if (termIds.has(id)) errors.push(`词条类型 id 重复：${id}`);
    termIds.add(id);
    if (!option.label.trim()) errors.push(`词条类型缺少显示名：${id}`);
  }

  return errors;
}

/** 品类重名提示（不阻止输入，保存时由这里/主进程拦）；excludeId 用于编辑自己。 */
export function duplicateKindNameHint(
  kinds: readonly Pick<KindConfig, 'id' | 'name'>[],
  name: string,
  excludeId?: string,
): string | null {
  const key = normalizeKindName(name);
  if (!key) return null;
  const exists = kinds.some(
    (kind) => kind.id !== excludeId && normalizeKindName(kind.name) === key,
  );
  return exists ? '已有同名品类，请换一个名字' : null;
}

/** 草稿是否与原始配置不同（用于切换品类时提示未保存）。 */
export function draftHasChanges(draft: KindDraft, original: KindConfig): boolean {
  return JSON.stringify(draftToUpdate(draft)) !== JSON.stringify(draftToUpdate(kindToDraft(original)));
}

/* ------------------------------------------------------------------ */
/* 列表编辑助手                                                        */
/* ------------------------------------------------------------------ */

/** 上移 / 下移一项；越界返回原数组（新数组）。 */
export function moveItem<T>(items: readonly T[], index: number, delta: number): T[] {
  const next = items.slice();
  const target = index + delta;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}

export function removeItem<T>(items: readonly T[], index: number): T[] {
  if (index < 0 || index >= items.length) return items.slice();
  return items.filter((_, current) => current !== index);
}

/** 追加一个预设类别（新 id，可删除）；清单为空，名称先占位。 */
export function addPresetDraft(): PresetDraft {
  return { id: `preset-${createId(8)}`, name: '新预设类别', checklist: [], isNew: true };
}

/** 追加一个词条类型；id 按品类命名空间生成，避免与已有 id 撞车。 */
export function addTermKindDraft(draft: KindDraft): TermKindDraft {
  const used = new Set(draft.termKinds.map((option) => option.id.trim()));
  let counter = draft.termKinds.length + 1;
  let id = `${draft.id}.custom${counter}`;
  while (used.has(id)) {
    counter += 1;
    id = `${draft.id}.custom${counter}`;
  }
  return { id, label: '新词条类型', isNew: true };
}

/** 删除预设：只允许删本次新加的（已有预设 id 不能删）。 */
export function removePresetDraft(draft: KindDraft, index: number): KindDraft {
  const preset = draft.categoryPresets[index];
  if (!preset || !preset.isNew) return draft;
  return { ...draft, categoryPresets: removeItem(draft.categoryPresets, index) };
}

/** 删除词条类型：允许；主进程要求至少保留 1 个，保存时校验。 */
export function removeTermKindDraft(draft: KindDraft, index: number): KindDraft {
  return { ...draft, termKinds: removeItem(draft.termKinds, index) };
}

/* ------------------------------------------------------------------ */
/* 收藏品数量 / 删除保护                                                */
/* ------------------------------------------------------------------ */

/** 按 kindId 统计收藏品数量；旧数据缺 kindId 记到 character。 */
export function countCollectionsByKind(
  collections: readonly Pick<CharacterSummary, 'kindId'>[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const collection of collections) {
    const kindId = collection.kindId ?? 'character';
    counts[kindId] = (counts[kindId] ?? 0) + 1;
  }
  return counts;
}

/** 内置不可删；有收藏品禁删（06 §9）。 */
export function canDeleteKind(kind: Pick<KindConfig, 'builtIn'>, collectionCount: number): boolean {
  return !kind.builtIn && collectionCount === 0;
}

/** 删除确认 / 禁用提示文案。 */
export function kindDeleteMessage(kind: Pick<KindConfig, 'name' | 'builtIn'>, count: number): string {
  if (kind.builtIn) return '内置品类不能删除';
  if (count > 0) return `品类「${kind.name}」里还有 ${count} 个收藏品，不能删除；请先移走或删掉它们`;
  return `删除品类「${kind.name}」只移除品类配置，不删除任何收藏品或词条。`;
}

/** 列表行摘要：结构 / 类别预设数量 / 词条类型数量 / 收藏品数量。 */
export function formatKindMeta(kind: KindConfig, collectionCount: number): string {
  return `结构 ${kind.structure} · 类别预设 ${kind.categoryPresets.length} · 词条类型 ${kind.termKinds.length} · 收藏品 ${collectionCount}`;
}

/** 新建自定义品类的名称校验（主进程还会查重）。 */
export function validateNewKindName(name: string): string | null {
  if (!name.trim()) return '品类名不能为空';
  if (!isValidKindName(name)) return '品类名不能超过 40 字';
  return null;
}

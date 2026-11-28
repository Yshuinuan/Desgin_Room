/**
 * 词条库的纯逻辑（R1–R9）：名称预检、别名 / 要点的字符串规则、搜索筛选排序、
 * 引用位置路径、空词条判断。所有函数无副作用，便于在 node 环境的 vitest 中覆盖。
 */

import {
  LEGACY_TERM_KIND_IDS,
  TERM_KIND_LABELS,
} from '../../../shared/constants';
import {
  normalizeTermName,
  termIsEmpty,
  type CharacterDocRef,
} from '../../../shared/domain';
import type {
  KindConfig,
  Term,
  TermKind,
  TermReferenceImage,
  TermReferenceLocation,
  TermWithStats,
} from '../../../shared/types';
import type { TermInput } from '../../../shared/ipc';

export type TermSortMode = 'recent' | 'references' | 'name';

/** 词条类型筛选：全部 / 某个品类组 / 某个具体类型。 */
export type TermKindFilter =
  | { scope: 'all' }
  | { scope: 'group'; groupId: string }
  | { scope: 'kind'; kindId: string };

export interface TermFilterState {
  /** 已防抖的搜索词；空串表示不过滤。 */
  query: string;
  kind: TermKindFilter;
  emptyOnly: boolean;
  sort: TermSortMode;
}

/* ------------------------------------------------------------------ */
/* 词条类型目录（P0c 品类配置按品类分组）                              */
/* ------------------------------------------------------------------ */

export const UNKNOWN_TERM_KIND_GROUP_ID = '__unknown__';

/** 一个词条类型在目录里的展示信息。 */
export interface TermKindGroupOption {
  id: string;
  label: string;
  groupId: string;
  groupName: string;
  groupOrder: number;
  order: number;
  /** false = 已从品类配置删除 / 未知类型。 */
  known: boolean;
  /** 旧六值（无论是否出现在 character.termKinds 里都归角色组）。 */
  legacy: boolean;
}

export interface TermKindGroup {
  id: string;
  name: string;
  order: number;
  /** 「未知」合成组（不来自品类配置）。 */
  unknown: boolean;
  options: TermKindGroupOption[];
}

export interface TermKindCatalog {
  /** 来自 P0c `品类.json` 的原始配置（未知组合成时为空数组）。 */
  kinds: KindConfig[];
  groups: TermKindGroup[];
  options: TermKindGroupOption[];
  byId: Map<string, TermKindGroupOption>;
}

const LEGACY_TERM_KIND_ID_SET = new Set<string>(LEGACY_TERM_KIND_IDS);

function legacyOption(id: string): { id: string; label: string; legacy: boolean } {
  return {
    id,
    label: TERM_KIND_LABELS[id] ?? '其他',
    legacy: true,
  };
}

/**
 * 从 P0c 品类配置构造展示目录（R1）：
 * - 组顺序按 `品类.json.kinds`；组内按 `termKinds`；
 * - 旧六值强制归 `character`，配置缺项用 P0c 常量补回；
 * - 不在任何组里的 kind（已删除类型 / 未知）归末尾「未知」组；
 * - 两个「其他」等靠 id + 组区分，不合并。
 */
export function buildTermKindCatalog(
  kinds: readonly KindConfig[],
  extraKindIds: readonly string[] = [],
): TermKindCatalog {
  const rawGroups: Array<{
    id: string;
    name: string;
    unknown: boolean;
    options: Array<{ id: string; label: string; legacy: boolean }>;
  }> = [];

  for (const kind of kinds) {
    const options = kind.termKinds.map((option) => ({
      id: option.id,
      label: option.label,
      legacy: LEGACY_TERM_KIND_ID_SET.has(option.id),
    }));
    if (kind.id === 'character') {
      const present = new Set(options.map((option) => option.id));
      for (const legacyId of LEGACY_TERM_KIND_IDS) {
        if (!present.has(legacyId)) options.push(legacyOption(legacyId));
      }
    }
    rawGroups.push({
      id: kind.id,
      name: kind.name,
      unknown: false,
      options,
    });
  }

  if (!rawGroups.some((group) => group.id === 'character')) {
    rawGroups.unshift({
      id: 'character',
      name: '角色',
      unknown: false,
      options: LEGACY_TERM_KIND_IDS.map((id) => legacyOption(id)),
    });
  }

  const knownIds = new Set<string>();
  for (const group of rawGroups) {
    for (const option of group.options) knownIds.add(option.id);
  }
  const unknownIds = Array.from(new Set(extraKindIds))
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && !knownIds.has(id));
  if (unknownIds.length > 0) {
    rawGroups.push({
      id: UNKNOWN_TERM_KIND_GROUP_ID,
      name: '未知',
      unknown: true,
      options: unknownIds.map((id) => ({
        id,
        label: `已删除类型：${id}`,
        legacy: false,
      })),
    });
  }

  const groups: TermKindGroup[] = rawGroups.map((group, groupOrder) => ({
    id: group.id,
    name: group.name,
    order: groupOrder,
    unknown: group.unknown,
    options: group.options.map((option, order) => ({
      ...option,
      groupId: group.id,
      groupName: group.name,
      groupOrder,
      order,
      known: !group.unknown,
    })),
  }));

  const byId = new Map<string, TermKindGroupOption>();
  for (const group of groups) {
    for (const option of group.options) {
      if (!byId.has(option.id)) byId.set(option.id, option);
    }
  }

  return {
    kinds: [...kinds],
    groups,
    options: groups.flatMap((group) => group.options),
    byId,
  };
}

/** 任意 id → 展示信息；未知 / 已删除类型返回「未知」组占位，不抛错。 */
export function resolveTermKind(
  catalog: TermKindCatalog,
  kindId: string | null | undefined,
): TermKindGroupOption {
  if (kindId) {
    const found = catalog.byId.get(kindId);
    if (found) return found;
  }
  return {
    id: kindId ?? '',
    label: kindId ? `已删除类型：${kindId}` : '其他',
    groupId: UNKNOWN_TERM_KIND_GROUP_ID,
    groupName: '未知',
    groupOrder: Number.MAX_SAFE_INTEGER,
    order: 0,
    known: false,
    legacy: false,
  };
}

/**
 * 类型显示名：优先品类配置，旧六值兜底 `TERM_KIND_LABELS`，未知显示
 * `已删除类型：<id>`。保留 catalog 可选，供没有品类数据的旧测试 / 兜底使用。
 */
export function termKindLabel(kindId: string, catalog?: TermKindCatalog): string {
  if (catalog) return resolveTermKind(catalog, kindId).label;
  if (!kindId) return '其他';
  return TERM_KIND_LABELS[kindId] ?? `已删除类型：${kindId}`;
}

/** 保存前的类型合法性预检（P0c 主进程仍会复核）。 */
export function validateTermKindSelection(
  kindId: string,
  catalog: TermKindCatalog,
): { ok: true; kindId: string } | { ok: false; message: string } {
  const trimmed = kindId.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: '请选择词条类型' };
  }
  const option = catalog.byId.get(trimmed);
  if (!option || !option.known) {
    return {
      ok: false,
      message: `词条类型「已删除类型：${trimmed}」已不存在，请重新选择`,
    };
  }
  return { ok: true, kindId: trimmed };
}

/**
 * 选择器的默认 kind（P6c 可传入收藏品 kindId 或具体 termKind id）：
 * - 具体 termKind id → 原样；
 * - 收藏品 kindId（如 scene）→ 该组「其他」（scene.other）；组内无 other 用第一项；
 * - 未知 / 无参 → 角色组 other（兼容旧行为）。
 */
export function defaultTermKindId(
  catalog: TermKindCatalog,
  defaultKindId?: string | null,
): string {
  const fallback = catalog.byId.has('other') ? 'other' : legacyOtherId(catalog);
  const value = defaultKindId?.trim();
  if (!value) return fallback;

  const direct = catalog.byId.get(value);
  if (direct) return direct.id;

  const group = catalog.groups.find((item) => item.id === value);
  if (!group || group.options.length === 0) return fallback;
  const groupOther = group.options.find(
    (option) =>
      option.id.endsWith('.other') || option.id === 'other' || option.label === '其他',
  );
  return groupOther?.id ?? group.options[0].id;
}

function legacyOtherId(catalog: TermKindCatalog): string {
  const character = catalog.groups.find((group) => group.id === 'character');
  return character?.options[0]?.id ?? 'other';
}

/* ------------------------------------------------------------------ */
/* 类型筛选（分组 / 具体类型）                                          */
/* ------------------------------------------------------------------ */

export function termKindFilterToValue(filter: TermKindFilter): string {
  if (filter.scope === 'group') return `group:${encodeURIComponent(filter.groupId)}`;
  if (filter.scope === 'kind') return `kind:${encodeURIComponent(filter.kindId)}`;
  return 'all';
}

export function termKindFilterFromValue(value: string): TermKindFilter {
  if (value.startsWith('group:')) {
    const groupId = decodeURIComponent(value.slice('group:'.length));
    if (groupId) return { scope: 'group', groupId };
  }
  if (value.startsWith('kind:')) {
    const kindId = decodeURIComponent(value.slice('kind:'.length));
    if (kindId) return { scope: 'kind', kindId };
  }
  return { scope: 'all' };
}

function matchesKindFilter(
  kindId: string,
  filter: TermKindFilter,
  catalog: TermKindCatalog,
): boolean {
  if (filter.scope === 'all') return true;
  if (filter.scope === 'kind') return kindId === filter.kindId;
  return resolveTermKind(catalog, kindId).groupId === filter.groupId;
}

export interface TermDraft {
  name: string;
  aliasesText: string;
  kind: TermKind;
  summary: string;
  pointsText: string;
  images: TermReferenceImage[];
}

export const TERM_SORT_OPTIONS: ReadonlyArray<{ value: TermSortMode; label: string }> = [
  { value: 'recent', label: '最近编辑' },
  { value: 'references', label: '引用次数从高到低' },
  { value: 'name', label: '名称' },
];

/* ------------------------------------------------------------------ */
/* 名称：与 P0 同口径，仅做前端预检（最终以主进程复核为准）             */
/* ------------------------------------------------------------------ */

export type TermNameValidation =
  | { ok: true; name: string }
  | { ok: false; reason: 'empty' | 'too-long' | 'duplicate'; message: string; existing?: TermWithStats };

/**
 * 名称预检：NFKC + 去首尾空格 + 忽略大小写后全局唯一（01 §4.5、R4）。
 * `excludeId` 用于改名时放过自己。
 */
export function validateTermName(
  rawName: string,
  terms: readonly TermWithStats[],
  excludeId?: string,
): TermNameValidation {
  const name = rawName.trim();
  if (name.length === 0) {
    return { ok: false, reason: 'empty', message: '词条名称不能为空' };
  }
  if (name.length > 200) {
    return { ok: false, reason: 'too-long', message: '词条名称最多 200 字' };
  }
  const normalized = normalizeTermName(name);
  const existing = terms.find(
    (term) => term.id !== excludeId && normalizeTermName(term.name) === normalized,
  );
  if (existing) {
    return {
      ok: false,
      reason: 'duplicate',
      message: `已有词条「${existing.name}」`,
      existing,
    };
  }
  return { ok: true, name };
}

/**
 * 名称是否可用（只看唯一性，不看空 / 长度）；与 P0 `termActions.isNameAvailable` 同口径。
 * 单独暴露给 picker 的新建输入做即时提示。
 */
export function isTermNameAvailable(
  rawName: string,
  terms: readonly TermWithStats[],
  excludeId?: string,
): boolean {
  return validateTermName(rawName, terms, excludeId).ok;
}

/* ------------------------------------------------------------------ */
/* 别名 / 要点 / 草稿                                                  */
/* ------------------------------------------------------------------ */

/** 别名输入：逗号（半角 / 全角）分隔，去掉首尾空白与空项；允许与别的词条重名（01 §9.2）。 */
export function parseAliases(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((alias) => alias.trim())
    .filter((alias) => alias.length > 0);
}

export function formatAliases(aliases: readonly string[]): string {
  return aliases.join('，');
}

/** 要点输入：一行一条；保存时只去掉完全空行，其余内容原样保留（R4）。 */
export function parsePoints(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
}

export function formatPoints(points: readonly string[]): string {
  return points.join('\n');
}

export function emptyDraft(): TermDraft {
  return {
    name: '',
    aliasesText: '',
    kind: 'other',
    summary: '',
    pointsText: '',
    images: [],
  };
}

/** 新建草稿是否已经有用户内容（决定切换时能否静默丢弃；只有类型变化也算内容）。 */
export function createDraftHasContent(draft: TermDraft): boolean {
  return (
    draft.name.trim().length > 0 ||
    draft.aliasesText.trim().length > 0 ||
    draft.summary.trim().length > 0 ||
    draft.pointsText.trim().length > 0 ||
    draft.images.length > 0 ||
    draft.kind !== 'other'
  );
}

export function termToDraft(term: Pick<Term, 'name' | 'aliases' | 'kind' | 'summary' | 'points' | 'images'>): TermDraft {
  return {
    name: term.name,
    aliasesText: formatAliases(term.aliases),
    kind: term.kind,
    summary: term.summary,
    pointsText: formatPoints(term.points),
    images: term.images.map((image) => ({ ...image })),
  };
}

/** 草稿 → 保存 payload（名称去首尾空格、别名去空项、要点去空行）。 */
export function draftToInput(draft: TermDraft): Omit<TermInput, 'id'> {
  return {
    name: draft.name.trim(),
    aliases: parseAliases(draft.aliasesText),
    kind: draft.kind,
    summary: draft.summary,
    points: parsePoints(draft.pointsText),
    images: draft.images.map((image) => ({ ...image })),
  };
}

/** 用最终保存结果比较，避免只敲了空格 / 空行也被当成修改。 */
export function draftSignature(draft: TermDraft): string {
  return JSON.stringify(draftToInput(draft));
}

export function termToDraftSignature(
  term: Pick<Term, 'name' | 'aliases' | 'kind' | 'summary' | 'points' | 'images'>,
): string {
  return draftSignature(termToDraft(term));
}

export function draftIsDirty(draft: TermDraft, term: Term): boolean {
  return draftSignature(draft) !== termToDraftSignature(term);
}

/** 空词条：没有一句话、也没有要点；别名 / 类型 / 参考图不算内容（01 §9.3、R7）。 */
export function isEmptyTerm(term: Pick<Term, 'summary' | 'points'>): boolean {
  return termIsEmpty(term);
}

export function countEmptyTerms(terms: readonly Pick<Term, 'summary' | 'points'>[]): number {
  return terms.reduce((sum, term) => sum + (isEmptyTerm(term) ? 1 : 0), 0);
}

/* ------------------------------------------------------------------ */
/* 搜索 / 筛选 / 排序（R2、R3、01 §9.5）                               */
/* ------------------------------------------------------------------ */

/** 名称 / 别名 / 一句话 / 要点的不区分大小写包含匹配；空查询恒真。 */
export function termMatchesQuery(
  term: Pick<Term, 'name' | 'aliases' | 'summary' | 'points'>,
  query: string,
): boolean {
  const needle = query.normalize('NFKC').trim().toLowerCase();
  if (needle.length === 0) return true;
  const haystack = [term.name, ...term.aliases, term.summary, ...term.points]
    .join('\n')
    .normalize('NFKC')
    .toLowerCase();
  return haystack.includes(needle);
}

/** 中文按本地排序（zh-Hans-CN），英文大小写不敏感；同权重时退回逐字比较保证顺序稳定。 */
const nameCollator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'base' });

export function compareTermNames(a: string, b: string): number {
  const primary = nameCollator.compare(a, b);
  if (primary !== 0) return primary;
  return a.localeCompare(b);
}

function updatedAtValue(term: Pick<Term, 'updatedAt'>): number {
  const value = Date.parse(term.updatedAt);
  return Number.isNaN(value) ? 0 : value;
}

export function sortTerms<T extends TermWithStats>(
  terms: readonly T[],
  sort: TermSortMode,
): T[] {
  const copy = terms.slice();
  if (sort === 'name') {
    copy.sort((a, b) => compareTermNames(a.name, b.name));
    return copy;
  }
  if (sort === 'references') {
    copy.sort(
      (a, b) =>
        b.referenceCount - a.referenceCount ||
        updatedAtValue(b) - updatedAtValue(a) ||
        compareTermNames(a.name, b.name),
    );
    return copy;
  }
  copy.sort(
    (a, b) =>
      updatedAtValue(b) - updatedAtValue(a) ||
      compareTermNames(a.name, b.name),
  );
  return copy;
}

export function filterAndSortTerms<T extends TermWithStats>(
  terms: readonly T[],
  filters: TermFilterState,
  catalog: TermKindCatalog,
): T[] {
  const filtered = terms.filter((term) => {
    if (!matchesKindFilter(term.kind, filters.kind, catalog)) return false;
    if (filters.emptyOnly && !isEmptyTerm(term)) return false;
    return termMatchesQuery(term, filters.query);
  });
  return sortTerms(filtered, filters.sort);
}

/** 当前是否有任何筛选（用于「没有匹配的词条」时显示「清空筛选」）。 */
export function hasActiveFilters(filters: TermFilterState): boolean {
  return (
    filters.query.trim().length > 0 ||
    filters.kind.scope !== 'all' ||
    filters.emptyOnly ||
    filters.sort !== 'recent'
  );
}

/* ------------------------------------------------------------------ */
/* 引用位置与跳转（R6、R10）                                           */
/* ------------------------------------------------------------------ */

/** 引用明细按容器位置展开；没有容器即「未归档」，类别可能为空（01 §9.4、§6.5）。 */
export function referenceBreadcrumb(
  reference: Pick<TermReferenceLocation, 'categoryName' | 'containerTitle'>,
): { category: string; container: string } {
  return {
    category: reference.categoryName ?? '未分类',
    container: reference.containerTitle ?? '未归档',
  };
}

/**
 * 引用位置 → 工作台深链接（与 P1 约定 `?focus=<元素id>`）。
 * 有容器时附带 `?mode=partition`（P0 已支持进入划分态）；不带 `container` 参数，避免猜 P2 契约。
 */
export function buildReferencePath(
  reference: Pick<TermReferenceLocation, 'characterId' | 'containerId' | 'elementId'>,
): string {
  const params = new URLSearchParams();
  params.set('focus', reference.elementId);
  if (reference.containerId) params.set('mode', 'partition');
  return `/character/${encodeURIComponent(reference.characterId)}/workspace?${params.toString()}`;
}

/** 词条库深链接（P4 也用它跳词条库；R10 的「在词条库中编辑」）。 */
export function buildTermLibraryPath(termId: string): string {
  return `/terms?term=${encodeURIComponent(termId)}`;
}

/**
 * 本地引用扫描：统计每个词条被多少张画布词条卡引用（按卡计数，不按角色 / 容器去重）。
 * 与 P0 `scanTermReferences` 的 count 口径一致；仅在词条库页面进入 / 聚焦 / 增删后调用。
 */
export function countTermCards(docs: readonly CharacterDocRef[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { doc } of docs) {
    for (const element of doc.elements) {
      if (element.type !== 'termCard') continue;
      counts.set(element.termId, (counts.get(element.termId) ?? 0) + 1);
    }
  }
  return counts;
}

/** 键盘上下移动（picker）：越界时环绕。 */
export function nextKeyboardIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

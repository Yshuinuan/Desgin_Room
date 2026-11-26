/**
 * 词条库的纯逻辑（R1–R9）：名称预检、别名 / 要点的字符串规则、搜索筛选排序、
 * 引用位置路径、空词条判断。所有函数无副作用，便于在 node 环境的 vitest 中覆盖。
 */

import { TERM_KIND_LABELS, TERM_KIND_ORDER } from '../../../shared/constants';
import {
  normalizeTermName,
  termIsEmpty,
  type CharacterDocRef,
} from '../../../shared/domain';
import type {
  Term,
  TermKind,
  TermReferenceImage,
  TermReferenceLocation,
  TermWithStats,
} from '../../../shared/types';
import type { TermInput } from '../../../shared/ipc';

export type TermSortMode = 'recent' | 'references' | 'name';
export type TermKindFilter = 'all' | TermKind;

export interface TermFilterState {
  /** 已防抖的搜索词；空串表示不过滤。 */
  query: string;
  kind: TermKindFilter;
  emptyOnly: boolean;
  sort: TermSortMode;
}

export interface TermDraft {
  name: string;
  aliasesText: string;
  kind: TermKind;
  summary: string;
  pointsText: string;
  images: TermReferenceImage[];
}

export const TERM_KIND_FILTERS: ReadonlyArray<{ value: TermKindFilter; label: string }> = [
  { value: 'all', label: '全部' },
  ...TERM_KIND_ORDER.map((kind) => ({ value: kind, label: TERM_KIND_LABELS[kind] })),
];

export const TERM_SORT_OPTIONS: ReadonlyArray<{ value: TermSortMode; label: string }> = [
  { value: 'recent', label: '最近编辑' },
  { value: 'references', label: '引用次数从高到低' },
  { value: 'name', label: '名称' },
];

export function termKindLabel(kind: TermKind): string {
  return TERM_KIND_LABELS[kind];
}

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
): T[] {
  const filtered = terms.filter((term) => {
    if (filters.kind !== 'all' && term.kind !== filters.kind) return false;
    if (filters.emptyOnly && !isEmptyTerm(term)) return false;
    return termMatchesQuery(term, filters.query);
  });
  return sortTerms(filtered, filters.sort);
}

/** 当前是否有任何筛选（用于「没有匹配的词条」时显示「清空筛选」）。 */
export function hasActiveFilters(filters: TermFilterState): boolean {
  return (
    filters.query.trim().length > 0 ||
    filters.kind !== 'all' ||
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

/**
 * 首页纯逻辑（R1–R4、R8、R9）：封面回退、排序、筛选、表单转换、删除影响统计、时间文案。
 *
 * 约束：
 * - 不读盘、不依赖 React，HomePage 与单测共用同一份实现；
 * - 统计字段一律以 P0 的 `CharacterSummary` 为准（进度按 A1、未归档按容器关联），不自己重算画布。
 */

import type { CharacterFolderFailure, CreateCharacterInput } from '../../../shared/ipc';
import type {
  CanvasDoc,
  CharacterMeta,
  CharacterSummary,
  KindConfig,
} from '../../../shared/types';

/* ------------------------------------------------------------------ */
/* 首页页签（06 §6.1–§6.3）                                             */
/* ------------------------------------------------------------------ */

export type HomeTab = 'character' | 'other';

export const HOME_TABS: ReadonlyArray<{ id: HomeTab; label: string }> = [
  { id: 'character', label: '角色' },
  { id: 'other', label: '奇物' },
];

export const HOME_TAB_STORAGE_KEY = 'qws.home.tab';
export const LAST_OTHER_KIND_STORAGE_KEY = 'qws.home.lastOtherKind';

/** localStorage 最小接口，便于单测传假实现（不依赖 jsdom）。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 默认页签：记住上次，第一次装落「角色」（06 §13.1 第 4 条）。 */
export function parseHomeTab(raw: string | null | undefined): HomeTab {
  return raw === 'other' ? 'other' : 'character';
}

export function homeTabLabel(tab: HomeTab): string {
  return tab === 'other' ? '奇物' : '角色';
}

export function readHomeTab(storage?: StorageLike | null): HomeTab {
  try {
    return parseHomeTab(storage?.getItem(HOME_TAB_STORAGE_KEY));
  } catch {
    return 'character';
  }
}

export function writeHomeTab(tab: HomeTab, storage?: StorageLike | null): void {
  try {
    storage?.setItem(HOME_TAB_STORAGE_KEY, tab);
  } catch {
    /* localStorage 不可用（隐私模式 / 测试环境）时按默认页签继续。 */
  }
}

export function readLastOtherKindId(storage?: StorageLike | null): string | null {
  try {
    const value = storage?.getItem(LAST_OTHER_KIND_STORAGE_KEY)?.trim();
    return value ? value : null;
  } catch {
    return null;
  }
}

export function writeLastOtherKindId(kindId: string, storage?: StorageLike | null): void {
  try {
    storage?.setItem(LAST_OTHER_KIND_STORAGE_KEY, kindId);
  } catch {
    /* 忽略：只是记住默认品类，丢了也不影响数据。 */
  }
}

/** 收藏品 → 页签：只有 `character` 品类进「角色」，其余（内置奇物 + 自定义）进「奇物」。 */
export function tabOfKindId(kindId: string | null | undefined): HomeTab {
  return (kindId ?? 'character') === 'character' ? 'character' : 'other';
}

/** 按页签拆分收藏品摘要（不修改入参，保持原顺序）。 */
export function splitByHomeTab(characters: readonly CharacterSummary[]): {
  character: CharacterSummary[];
  other: CharacterSummary[];
} {
  const result: { character: CharacterSummary[]; other: CharacterSummary[] } = {
    character: [],
    other: [],
  };
  for (const character of characters) result[tabOfKindId(character.kindId)].push(character);
  return result;
}

/**
 * 建立弹窗的默认品类（06 §6.3）：
 * - 角色页签 → 角色品类；
 * - 奇物页签 → 上次用过的奇物品类；没有/已删 → 场景；再没有 → 第一个非角色品类。
 * 品类为空时回退 'character'，由弹窗显示品类接口错误。
 */
export function defaultCreateKindId(
  tab: HomeTab,
  kinds: readonly KindConfig[],
  lastOtherKindId?: string | null,
): string {
  const character = kinds.find((kind) => kind.id === 'character');
  if (tab === 'character') return character?.id ?? kinds[0]?.id ?? 'character';

  const others = kinds.filter((kind) => kind.id !== 'character');
  const last = lastOtherKindId ? others.find((kind) => kind.id === lastOtherKindId) : undefined;
  return (
    last?.id ??
    others.find((kind) => kind.id === 'scene')?.id ??
    others[0]?.id ??
    character?.id ??
    kinds[0]?.id ??
    'scene'
  );
}

/* ------------------------------------------------------------------ */
/* 卡片文案（06 §6.1：角色与奇物口径故意不同）                          */
/* ------------------------------------------------------------------ */

/** 奇物卡片的类别计数：`类别 N 个`。 */
export function formatCategoryCount(categoryCount: number): string {
  return `类别 ${categoryCount} 个`;
}

/** 页签统计文案：`共 N 个角色` / `共 N 件奇物`。 */
export function formatTabCount(tab: HomeTab, count: number): string {
  return tab === 'other' ? `共 ${count} 件奇物` : `共 ${count} 个角色`;
}

/* ------------------------------------------------------------------ */
/* 排序 / 筛选                                                         */
/* ------------------------------------------------------------------ */

export type HomeSort = 'recent' | 'name' | 'progress';
export type HomeFilter = 'all' | 'unfinished' | 'unarchived' | 'tag';

export interface HomeQuery {
  sort: HomeSort;
  filter: HomeFilter;
  /** `filter === 'tag'` 时生效；null 表示按标签筛选但还没选标签。 */
  tag: string | null;
}

export const HOME_SORT_OPTIONS: ReadonlyArray<{ value: HomeSort; label: string }> = [
  { value: 'recent', label: '最近编辑' },
  { value: 'name', label: '名字' },
  { value: 'progress', label: '进度从低到高' },
];

export const HOME_FILTER_OPTIONS: ReadonlyArray<{ value: HomeFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'unfinished', label: '没拆完' },
  { value: 'unarchived', label: '有未归档' },
  { value: 'tag', label: '按标签' },
];

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });

function compareName(a: CharacterSummary, b: CharacterSummary): number {
  return collator.compare(a.name, b.name) || a.id.localeCompare(b.id);
}

/** 按名字去重、去空、排序的标签集合（R4：标签从现有角色标签里取）。 */
export function collectTags(characters: readonly CharacterSummary[]): string[] {
  const tags = new Set<string>();
  for (const character of characters) {
    for (const tag of character.tags) {
      const trimmed = tag.trim();
      if (trimmed) tags.add(trimmed);
    }
  }
  return [...tags].sort((a, b) => collator.compare(a, b));
}

/** 筛选 + 排序可叠加（R4）；返回新数组，不修改入参。 */
export function filterAndSortCharacters(
  characters: readonly CharacterSummary[],
  query: HomeQuery,
): CharacterSummary[] {
  const filtered = characters.filter((character) => {
    switch (query.filter) {
      case 'unfinished':
        return character.progress < 100;
      case 'unarchived':
        return character.unarchivedCount > 0;
      case 'tag':
        return query.tag !== null && character.tags.some((tag) => tag.trim() === query.tag);
      case 'all':
      default:
        return true;
    }
  });

  return filtered.slice().sort((a, b) => {
    switch (query.sort) {
      case 'name':
        return compareName(a, b);
      case 'progress':
        return a.progress - b.progress || compareName(a, b);
      case 'recent':
      default:
        // ISO 时间字符串按字典序比较等价于按时间比较（同一格式）。
        return b.updatedAt.localeCompare(a.updatedAt) || compareName(a, b);
    }
  });
}

/** 首页顶部的汇总：总数、没拆完、有未归档。 */
export function summarizeWall(characters: readonly CharacterSummary[]): {
  total: number;
  unfinished: number;
  unarchived: number;
} {
  return {
    total: characters.length,
    unfinished: characters.filter((character) => character.progress < 100).length,
    unarchived: characters.filter((character) => character.unarchivedCount > 0).length,
  };
}

/** 是否有生效中的筛选（用于「清除筛选」按钮与无结果提示）。 */
export function hasActiveFilter(query: Pick<HomeQuery, 'filter' | 'tag'>): boolean {
  return query.filter !== 'all' || query.tag !== null;
}

/* ------------------------------------------------------------------ */
/* 封面回退（R1、AC2）                                                  */
/* ------------------------------------------------------------------ */

export type CoverView =
  | { kind: 'image'; url: string }
  | { kind: 'letter'; letter: string };

/** 名字首字：按字素取第一个（emoji / 代理对安全），空名回退 `?`。 */
export function nameInitial(name: string): string {
  const trimmed = name.trim();
  const first = Array.from(trimmed)[0];
  return first ?? '?';
}

/**
 * 封面三级回退的渲染决策：P0 摘要已按 `coverElementId → 左上角图片` 算好 `coverUrl`，
 * 这里只做第三级（名字首字色块）；图片 404 时由卡片 `onError` 再回退到首字。
 */
export function coverView(character: Pick<CharacterSummary, 'name' | 'coverUrl'>): CoverView {
  const url = typeof character.coverUrl === 'string' ? character.coverUrl.trim() : '';
  if (url) return { kind: 'image', url };
  return { kind: 'letter', letter: nameInitial(character.name) };
}

/** 卡片分类计数文案（01 §11.1 原文，不用 03 的缩写）。 */
export function formatCounts(
  character: Pick<CharacterSummary, 'outfitCount' | 'actionCount'>,
): string {
  return `服装 ${character.outfitCount} 套 · 动作 ${character.actionCount} 个`;
}

/* ------------------------------------------------------------------ */
/* 时间文案                                                            */
/* ------------------------------------------------------------------ */

function toDate(iso: string): Date | null {
  if (typeof iso !== 'string' || iso.trim() === '') return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** 绝对时间：`YYYY-MM-DD HH:mm`（本地时区，用于悬浮提示）。 */
export function formatDateTime(iso: string): string {
  const date = toDate(iso);
  if (!date) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

/** 卡片副行时间：刚刚 / N 分钟前 / 今天 HH:mm / 昨天 HH:mm / M 月 D 日 / YYYY 年 M 月 D 日。 */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const date = toDate(iso);
  if (!date) return '';
  const diff = now.getTime() - date.getTime();
  if (diff < 0) return formatDateTime(iso);

  const minute = 60_000;
  const hour = 3_600_000;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (sameDay(date, now)) {
    return `今天 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(date, yesterday)) {
    return `昨天 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  }
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

/* ------------------------------------------------------------------ */
/* 新建 / 编辑表单                                                      */
/* ------------------------------------------------------------------ */

export interface CharacterFormValues {
  name: string;
  aliases: string;
  source: string;
  tags: string;
  summary: string;
  note: string;
}

export const EMPTY_CHARACTER_FORM: CharacterFormValues = {
  name: '',
  aliases: '',
  source: '',
  tags: '',
  summary: '',
  note: '',
};

export interface CharacterFormErrors {
  name?: string;
}

/** 逗号 / 中文逗号 / 顿号 / 分号 / 换行分隔的列表，去空、去重、保持顺序。 */
export function splitList(input: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of input.split(/[,，、;；\n\r]+/)) {
    const value = raw.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function joinList(values: readonly string[]): string {
  return values.join('、');
}

export function formFromMeta(
  meta: Pick<CharacterMeta, 'name' | 'aliases' | 'source' | 'tags' | 'summary' | 'note'>,
): CharacterFormValues {
  return {
    name: meta.name,
    aliases: joinList(meta.aliases),
    source: meta.source,
    tags: joinList(meta.tags),
    summary: meta.summary,
    note: meta.note,
  };
}

/** 名字必填（去首尾空格后非空），其余字段可选（R2）。 */
export function validateCharacterForm(values: CharacterFormValues): CharacterFormErrors {
  return values.name.trim() === '' ? { name: '名字不能为空' } : {};
}

/** 已有同名收藏品则返回提示（不阻止创建，R2）；excludeId 用于编辑时排除自己。 */
export function duplicateNameHint(
  characters: readonly Pick<CharacterSummary, 'id' | 'name'>[],
  name: string,
  excludeId?: string,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const exists = characters.some(
    (character) => character.id !== excludeId && character.name.trim() === trimmed,
  );
  return exists ? '已有同名收藏品，仍可创建' : null;
}

export function formToCreateInput(values: CharacterFormValues): CreateCharacterInput {
  return {
    name: values.name.trim(),
    aliases: splitList(values.aliases),
    source: values.source.trim(),
    tags: splitList(values.tags),
    summary: values.summary.trim(),
    note: values.note.trim(),
  };
}

export type CharacterMetaPatch = Pick<
  CharacterMeta,
  'name' | 'aliases' | 'source' | 'tags' | 'summary' | 'note'
>;

export function formToMetaPatch(values: CharacterFormValues): CharacterMetaPatch {
  return {
    name: values.name.trim(),
    aliases: splitList(values.aliases),
    source: values.source.trim(),
    tags: splitList(values.tags),
    summary: values.summary.trim(),
    note: values.note.trim(),
  };
}

/* ------------------------------------------------------------------ */
/* 删除角色（R3、AC4）                                                 */
/* ------------------------------------------------------------------ */

export interface DeletionImpact {
  imageCount: number;
  categoryCount: number;
  containerCount: number;
  termCardCount: number;
  elementCount: number;
}

/** 删除前必须列出的数量：图片、类别、词条卡（另附容器与元素总数）。 */
export function countDeletionImpact(doc: Pick<CanvasDoc, 'elements' | 'categories' | 'containers'>): DeletionImpact {
  let imageCount = 0;
  let termCardCount = 0;
  for (const element of doc.elements) {
    if (element.type === 'image') imageCount += 1;
    if (element.type === 'termCard') termCardCount += 1;
  }
  return {
    imageCount,
    categoryCount: doc.categories.length,
    containerCount: doc.containers.length,
    termCardCount,
    elementCount: doc.elements.length,
  };
}

/** 二次确认文案：数量 + 词条保留、图片随收藏品删除（AC4）。 */
export function deletionMessage(characterName: string, impact: DeletionImpact): string {
  return (
    `将删除收藏品「${characterName}」：图片 ${impact.imageCount} 张、` +
    `类别 ${impact.categoryCount} 个（含容器 ${impact.containerCount} 个）、` +
    `词条卡 ${impact.termCardCount} 张。` +
    '图片文件会一起删除；词条本身保留，其它收藏品里的卡片不受影响。此操作不可撤销。'
  );
}

/* ------------------------------------------------------------------ */
/* 损坏角色目录（R5：P0 API 提供失败项，P4 只读展示）                    */
/* ------------------------------------------------------------------ */

/**
 * 读取失败的角色目录卡片数据。`characters.list()` 仍会跳过坏目录以保证首页可用；
 * `characters.listFailures()` 把目录名 / 路径 / 错误交给首页展示，不自动修复、不覆盖原文件。
 */
export type CharacterFailure = CharacterFolderFailure;

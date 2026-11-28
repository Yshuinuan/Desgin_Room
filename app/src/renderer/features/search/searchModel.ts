/**
 * 全局搜索纯逻辑（R5、R6、AC5、AC6）：内存索引、分组命中、挂载路径、跳转路由。
 *
 * 约束：
 * - 不读盘、不依赖 React；输入是已加载好的角色文档与词条，打开搜索时由 `searchCache` 统一加载；
 * - 一次查询只在内存里遍历，不在渲染函数里调 IPC；
 * - 跳转 URL 契约固定：`?focus=` / `?mode=partition&category=` / `?mode=partition&container=` / `/terms?term=`。
 */

import { CATEGORY_KIND_LABELS } from '../../../shared/constants';
import { kindNameOf, termKindLabel } from '../../../shared/kinds';
import type {
  CanvasDoc,
  Category,
  CharacterMeta,
  Container,
  KindConfig,
  Term,
} from '../../../shared/types';

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

export type SearchGroupKind = 'character' | 'category' | 'container' | 'text' | 'image' | 'term';

/** 分组顺序固定为：收藏品 / 类别 / 容器 / 画布文字 / 图片 / 词条。 */
export const SEARCH_GROUP_ORDER: readonly SearchGroupKind[] = [
  'character',
  'category',
  'container',
  'text',
  'image',
  'term',
];

export const SEARCH_GROUP_LABELS: Record<SearchGroupKind, string> = {
  character: '收藏品',
  category: '类别',
  container: '容器',
  text: '画布文字',
  image: '图片',
  term: '词条',
};

/**
 * 搜索范围（06 §6.4）：默认当前页签（角色 / 奇物），「全部搜」为 all。
 * 词条不受范围影响，始终全局搜索。
 */
export type SearchScope = 'all' | 'character' | 'other';

export const SEARCH_SCOPE_LABELS: Record<SearchScope, string> = {
  all: '全部搜',
  character: '角色',
  other: '奇物',
};

/** 收藏品是否在当前范围内；kindId 缺省按角色处理（旧数据兼容）。 */
export function matchesSearchScope(
  scope: SearchScope,
  kindId: string | null | undefined,
): boolean {
  if (scope === 'all') return true;
  return ((kindId ?? 'character') === 'character' ? 'character' : 'other') === scope;
}

/** 收藏品文档读取失败的记录（搜索会跳过该收藏品并给出提示）。 */
export interface SearchCharacterFailure {
  characterId?: string;
  name?: string;
  message: string;
}

export interface SearchCharacterEntry {
  meta: CharacterMeta;
  doc: CanvasDoc;
}

export interface SearchIndexInput {
  characters: readonly SearchCharacterEntry[];
  terms: readonly Term[];
  kinds?: readonly KindConfig[];
  failures?: readonly SearchCharacterFailure[];
  /** 非收藏品数据的降级提示（例如词条库读取失败）。 */
  warnings?: readonly string[];
}

export interface SearchSnippet {
  before: string;
  match: string;
  after: string;
}

export interface SearchResult {
  /** 同一实体在一次结果里只出现一次。 */
  id: string;
  group: SearchGroupKind;
  title: string;
  /** 挂载路径 / 来源：`收藏品名（品类） > 类别 > 容器`，词条为 `词条 · 类型`。 */
  pathText: string;
  /** 命中的字段名：名字 / 别名 / 出处 / 标签 / 名称 / 备注 / 正文 / 原文件名 / 一句话 / 要点。 */
  matchedField: string;
  /** 命中字段的上下文（命中的文字已在标题里时为空，避免重复）。 */
  detail: SearchSnippet | null;
  /** 附加标记：未归档 / 已停用 / 服装套 …… */
  badge: string | null;
  route: string;
  characterId: string | null;
  /** 收藏品所属品类（词条结果为 null）；每行必须能看出品类（06 §6.4）。 */
  kindId: string | null;
  kindName: string | null;
}

export interface SearchGroup {
  kind: SearchGroupKind;
  label: string;
  /** 命中总数（`results` 可能被截断）。 */
  total: number;
  results: SearchResult[];
}

interface IndexedCharacter extends SearchCharacterEntry {
  categoryById: Map<string, Category>;
  containersByElement: Map<string, Container[]>;
}

export interface SearchIndex {
  readonly characters: readonly IndexedCharacter[];
  readonly terms: readonly Term[];
  readonly kinds: readonly KindConfig[];
  readonly failures: readonly SearchCharacterFailure[];
  readonly warnings: readonly string[];
}

/* ------------------------------------------------------------------ */
/* 索引                                                                */
/* ------------------------------------------------------------------ */

/** 预先把类别 / 元素→容器 的查找表建好，搜索时不再重复扫描。 */
export function createSearchIndex(input: SearchIndexInput): SearchIndex {
  const characters: IndexedCharacter[] = input.characters.map(({ meta, doc }) => {
    const categoryById = new Map<string, Category>();
    for (const category of doc.categories) categoryById.set(category.id, category);
    const containersByElement = new Map<string, Container[]>();
    for (const container of doc.containers) {
      for (const elementId of container.elementIds) {
        const list = containersByElement.get(elementId);
        if (list) list.push(container);
        else containersByElement.set(elementId, [container]);
      }
    }
    return { meta, doc, categoryById, containersByElement };
  });

  return {
    characters,
    terms: input.terms.slice(),
    kinds: (input.kinds ?? []).slice(),
    failures: (input.failures ?? []).slice(),
    warnings: (input.warnings ?? []).slice(),
  };
}

/* ------------------------------------------------------------------ */
/* 文本匹配与摘要                                                       */
/* ------------------------------------------------------------------ */

/** 查询归一：去首尾空格 + 忽略大小写（中文不受影响）。 */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

const WHITESPACE = /\s+/g;

function flattenText(text: string): string {
  return text.replace(WHITESPACE, ' ').trim();
}

/** 截断成单行标题；超出部分用省略号（命中位置由 detail 负责展示）。 */
export function clipText(text: string, maxLength = 48): string {
  const flat = flattenText(text);
  if (flat.length <= maxLength) return flat;
  return `${flat.slice(0, maxLength)}…`;
}

/**
 * 取命中位置前后的上下文，命中片段单独返回给界面加粗。
 * 文本先压成单行；未命中（例如大小写/全半角差异）时返回 null，由调用方退回整段。
 */
export function snippetOf(text: string, query: string, radius = 36): SearchSnippet | null {
  const needle = normalizeQuery(query);
  if (!needle) return null;
  const flat = flattenText(text);
  const index = flat.toLowerCase().indexOf(needle);
  if (index < 0) return null;
  const start = Math.max(0, index - radius);
  const end = Math.min(flat.length, index + needle.length + radius);
  return {
    before: `${start > 0 ? '…' : ''}${flat.slice(start, index)}`,
    match: flat.slice(index, index + needle.length),
    after: `${flat.slice(index + needle.length, end)}${end < flat.length ? '…' : ''}`,
  };
}

interface SearchField {
  label: string;
  text: string;
}

interface FieldHit {
  field: string;
  text: string;
  /** 0 完全相同 / 1 前缀 / 2 包含（越小越靠前）。 */
  rank: number;
  /** 字段优先级（名字 > 别名 > 出处 > 标签……）。 */
  order: number;
}

/** 按字段优先级找第一个命中；同优先级取更靠前的字段。 */
function findHit(fields: readonly SearchField[], query: string): FieldHit | null {
  let best: FieldHit | null = null;
  for (let order = 0; order < fields.length; order += 1) {
    const field = fields[order];
    if (!field.text) continue;
    const lower = field.text.toLowerCase();
    const index = lower.indexOf(query);
    if (index < 0) continue;
    const rank = lower === query ? 0 : index === 0 ? 1 : 2;
    if (!best || rank < best.rank || (rank === best.rank && order < best.order)) {
      best = { field: field.label, text: field.text, rank, order };
    }
  }
  return best;
}

/** 命中文字已出现在标题里时不再重复展示上下文。 */
function detailFor(hit: FieldHit, query: string, title: string): SearchSnippet | null {
  const snippet = snippetOf(hit.text, query);
  if (!snippet) return null;
  return title.toLowerCase().includes(snippet.match.toLowerCase()) ? null : snippet;
}

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });

/* ------------------------------------------------------------------ */
/* 跳转路由（R6）                                                      */
/* ------------------------------------------------------------------ */

export type SearchJumpTarget =
  | { kind: 'character' }
  | { kind: 'category'; categoryId: string }
  | { kind: 'container'; containerId: string }
  | { kind: 'element'; elementId: string }
  | { kind: 'term'; termId: string };

/**
 * 搜索结果 → 路由（与原 URL 契约一致）：
 * - 角色：`/character/<id>/workspace`
 * - 类别：`/character/<id>/workspace?mode=partition&category=<id>`
 * - 容器：`/character/<id>/workspace?mode=partition&container=<id>`
 * - 画布文字 / 图片：`/character/<id>/workspace?focus=<元素id>`
 * - 词条：`/terms?term=<词条id>`
 */
export function buildSearchRoute(characterId: string | null, target: SearchJumpTarget): string {
  if (target.kind === 'term') return `/terms?term=${encodeURIComponent(target.termId)}`;
  if (!characterId) return '/';
  const base = `/character/${encodeURIComponent(characterId)}/workspace`;
  switch (target.kind) {
    case 'category':
      return `${base}?mode=partition&category=${encodeURIComponent(target.categoryId)}`;
    case 'container':
      return `${base}?mode=partition&container=${encodeURIComponent(target.containerId)}`;
    case 'element':
      return `${base}?focus=${encodeURIComponent(target.elementId)}`;
    case 'character':
    default:
      return base;
  }
}

/* ------------------------------------------------------------------ */
/* 路径                                                                */
/* ------------------------------------------------------------------ */

function primaryContainer(containers: readonly Container[]): Container | null {
  if (containers.length === 0) return null;
  return containers
    .slice()
    .sort((a, b) => a.order - b.order || collator.compare(a.title, b.title))[0];
}

function elementPathText(
  characterName: string,
  kindName: string,
  containers: readonly Container[],
  categoryById: ReadonlyMap<string, Category>,
): string {
  const prefix = `${characterName}（${kindName}）`;
  const primary = primaryContainer(containers);
  if (!primary) return `${prefix} > 未归档`;
  const category = primary.categoryId ? categoryById.get(primary.categoryId) : undefined;
  return `${prefix} > ${category?.name ?? '未分类'} > ${primary.title}`;
}

/* ------------------------------------------------------------------ */
/* 检索                                                                */
/* ------------------------------------------------------------------ */

export interface SearchOptions {
  /** 每组最多返回多少条；默认 20。总数仍返回真实命中数。 */
  limitPerGroup?: number;
  /** 收藏品范围：默认全部（all）；词条不受影响。 */
  scope?: SearchScope;
}

interface ScoredResult {
  result: SearchResult;
  rank: number;
}

function compareScored(a: ScoredResult, b: ScoredResult): number {
  return (
    a.rank - b.rank ||
    collator.compare(a.result.pathText, b.result.pathText) ||
    collator.compare(a.result.title, b.result.title) ||
    a.result.id.localeCompare(b.result.id)
  );
}

function toGroup(kind: SearchGroupKind, scored: ScoredResult[], limit: number): SearchGroup {
  const sorted = scored.slice().sort(compareScored);
  return {
    kind,
    label: SEARCH_GROUP_LABELS[kind],
    total: sorted.length,
    results: sorted.slice(0, limit).map((entry) => entry.result),
  };
}

/**
 * 一次搜索：分组、去重、路径、路由全部算好。
 * 空查询返回空数组（界面显示最近编辑或输入提示）。
 */
export function searchIndex(
  index: SearchIndex,
  query: string,
  options: SearchOptions = {},
): SearchGroup[] {
  const normalized = normalizeQuery(query);
  if (!normalized) return [];
  const limit = Math.max(1, options.limitPerGroup ?? 20);
  const scope = options.scope ?? 'all';

  const buckets = new Map<SearchGroupKind, ScoredResult[]>();
  const push = (group: SearchGroupKind, scored: ScoredResult): void => {
    const bucket = buckets.get(group);
    if (bucket) bucket.push(scored);
    else buckets.set(group, [scored]);
  };

  for (const character of index.characters) {
    const { meta, doc, categoryById, containersByElement } = character;
    // 06 §6.4：默认只搜当前页签的收藏品；词条在下面单独且不受范围影响。
    if (!matchesSearchScope(scope, meta.kindId)) continue;
    const kindName = kindNameOf(index.kinds, meta.kindId);
    const pathPrefix = `${meta.name}（${kindName}）`;

    /* 收藏品：名字、别名、出处、标签 */
    const characterFields: SearchField[] = [{ label: '名字', text: meta.name }];
    for (const alias of meta.aliases) characterFields.push({ label: '别名', text: alias });
    if (meta.source) characterFields.push({ label: '出处', text: meta.source });
    for (const tag of meta.tags) characterFields.push({ label: '标签', text: tag });
    const characterHit = findHit(characterFields, normalized);
    if (characterHit) {
      push('character', {
        rank: characterHit.rank,
        result: {
          id: `character:${meta.id}`,
          group: 'character',
          title: meta.name,
          pathText: `收藏品 · ${kindName}`,
          matchedField: characterHit.field,
          detail: detailFor(characterHit, normalized, meta.name),
          badge: null,
          route: buildSearchRoute(meta.id, { kind: 'character' }),
          characterId: meta.id,
          kindId: meta.kindId ?? 'character',
          kindName,
        },
      });
    }

    /* 类别：名称、别名 */
    for (const category of doc.categories) {
      const fields: SearchField[] = [{ label: '名称', text: category.name }];
      for (const alias of category.aliases) fields.push({ label: '别名', text: alias });
      const hit = findHit(fields, normalized);
      if (!hit) continue;
      push('category', {
        rank: hit.rank,
        result: {
          id: `category:${meta.id}:${category.id}`,
          group: 'category',
          title: category.name,
          pathText: `${pathPrefix} > 类别`,
          matchedField: hit.field,
          detail: detailFor(hit, normalized, category.name),
          badge: category.disabled
            ? `${CATEGORY_KIND_LABELS[category.kind]} · 已停用`
            : CATEGORY_KIND_LABELS[category.kind],
          route: buildSearchRoute(meta.id, { kind: 'category', categoryId: category.id }),
          characterId: meta.id,
          kindId: meta.kindId ?? 'character',
          kindName,
        },
      });
    }

    /* 容器：标题、备注 */
    for (const container of doc.containers) {
      const fields: SearchField[] = [{ label: '标题', text: container.title }];
      if (container.note) fields.push({ label: '备注', text: container.note });
      const hit = findHit(fields, normalized);
      if (!hit) continue;
      const category = container.categoryId ? categoryById.get(container.categoryId) : undefined;
      push('container', {
        rank: hit.rank,
        result: {
          id: `container:${meta.id}:${container.id}`,
          group: 'container',
          title: container.title,
          pathText: `${pathPrefix} > ${category?.name ?? '未分类'} > ${container.title}`,
          matchedField: hit.field,
          detail: detailFor(hit, normalized, container.title),
          badge: null,
          route: buildSearchRoute(meta.id, { kind: 'container', containerId: container.id }),
          characterId: meta.id,
          kindId: meta.kindId ?? 'character',
          kindName,
        },
      });
    }

    /* 画布文字 / 图片：正文、原文件名；未归档要标出来 */
    for (const element of doc.elements) {
      if (element.type !== 'text' && element.type !== 'image') continue;
      const fields: SearchField[] =
        element.type === 'text'
          ? [{ label: '正文', text: element.text }]
          : [{ label: '原文件名', text: element.originalName }];
      const hit = findHit(fields, normalized);
      if (!hit) continue;
      const containers = containersByElement.get(element.id) ?? [];
      const title = element.type === 'text' ? clipText(element.text) : element.originalName;
      const isText = element.type === 'text';
      push(isText ? 'text' : 'image', {
        rank: hit.rank,
        result: {
          id: `${isText ? 'text' : 'image'}:${meta.id}:${element.id}`,
          group: isText ? 'text' : 'image',
          title,
          pathText: elementPathText(meta.name, kindName, containers, categoryById),
          matchedField: hit.field,
          detail: detailFor(hit, normalized, title),
          badge: containers.length === 0 ? '未归档' : null,
          route: buildSearchRoute(meta.id, { kind: 'element', elementId: element.id }),
          characterId: meta.id,
          kindId: meta.kindId ?? 'character',
          kindName,
        },
      });
    }
  }

  /* 词条：名称、别名、一句话、要点（跨品类共用，始终全局搜索） */
  for (const term of index.terms) {
    const fields: SearchField[] = [{ label: '名称', text: term.name }];
    for (const alias of term.aliases) fields.push({ label: '别名', text: alias });
    if (term.summary) fields.push({ label: '一句话', text: term.summary });
    for (const point of term.points) fields.push({ label: '要点', text: point });
    const hit = findHit(fields, normalized);
    if (!hit) continue;
    push('term', {
      rank: hit.rank,
      result: {
        id: `term:${term.id}`,
        group: 'term',
        title: term.name,
        pathText: `词条 · ${termKindLabel(term.kind, index.kinds)}`,
        matchedField: hit.field,
        detail: detailFor(hit, normalized, term.name),
        badge: null,
        route: buildSearchRoute(null, { kind: 'term', termId: term.id }),
        characterId: null,
        kindId: null,
        kindName: null,
      },
    });
  }

  return SEARCH_GROUP_ORDER.filter((kind) => (buckets.get(kind)?.length ?? 0) > 0).map((kind) =>
    toGroup(kind, buckets.get(kind) ?? [], limit),
  );
}

/** 空查询时的「最近编辑」列表（最多 n 个），按搜索范围过滤。 */
export function recentCharacters(
  index: SearchIndex,
  limit = 8,
  scope: SearchScope = 'all',
): SearchCharacterEntry[] {
  return index.characters
    .filter((character) => matchesSearchScope(scope, character.meta.kindId))
    .slice()
    .sort(
      (a, b) =>
        b.meta.updatedAt.localeCompare(a.meta.updatedAt) ||
        collator.compare(a.meta.name, b.meta.name),
    )
    .slice(0, limit)
    .map(({ meta, doc }) => ({ meta, doc }));
}

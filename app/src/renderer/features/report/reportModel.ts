/**
 * 报告计算（01 §4.4、§10.1–10.6；任务书 R1、R3–R6；06 §6.6；07 §5）：
 * 从当前 `CanvasDoc` + 词条库现算，不存第二份数据；纯函数，无 React / DOM / 文件访问。
 *
 * 结构：收藏品 → 章（启用类别，按 order）→ 节（顶层容器，按 order）→ 小节（子容器，按 order）→ 元素。
 * 节内顺序：备注 → 图片（A8 排序）→ 文字（A8）→ 有标签箭头（起点排序）→ 涉及词条（按名称）。
 */

import {
  activeCategoriesInOrder,
  categoryProgress,
  containersOfCategory,
  isArrowElement,
  isImageElement,
  isTermCardElement,
  isTextElement,
  parentIdOf,
  sortContainers,
  sortElementsForReport,
  unarchivedElements,
} from '../../../shared/domain';
import { CATEGORY_KIND_LABELS, REPORT_ROW_THRESHOLD } from '../../../shared/constants';
import { categoryKindId, createBuiltinKinds, defaultKindName } from '../../../shared/kinds';
import { displayName } from '../../../shared/ids';
import type {
  ArrowElement,
  CanvasDoc,
  CanvasElement,
  Category,
  CategoryKind,
  CharacterMeta,
  ChecklistProgress,
  Container,
  ImageElement,
  KindConfig,
  TermCardElement,
  TermWithStats,
  TextElement,
} from '../../../shared/types';

/** 未归类容器提示（预览与导出共用这一句）。 */
export const UNASSIGNED_CONTAINER_HINT = '另有 {count} 个容器未归类别，未纳入报告';
/** 未归档章标题。 */
export const UNARCHIVED_TITLE = '未归档';
/** 没有启用类别时的空状态提示。 */
export const NO_CHAPTER_HINT = '还没有类别。去划分里建一个，报告会自动出现';
/** 未知词条 / 词条库未就绪时的占位名（仅影响显示，不丢数据）。 */
export const UNKNOWN_TERM_NAME = '（未知词条）';
/** 空父节 / 空子节的占位文案。 */
export const EMPTY_SECTION_HINT = '（本节还没有内容）';
export const EMPTY_SUBSECTION_HINT = '（本小节还没有内容）';

const NAME_COLLATOR = new Intl.Collator('zh-Hans-CN');

export interface ReportImage {
  elementId: string;
  /** 角色 `图片/` 下的入库文件名，导出时按它映射 assets。 */
  fileName: string;
  /** 原文件名（可空）。 */
  originalName: string;
  /** 显示 / 导出占位统一用：原文件名优先，空则入库名。 */
  displayName: string;
  /** 节内图号，从 1 开始。 */
  number: number;
}

export interface ReportText {
  elementId: string;
  /** 保留换行（`\r\n` 已归一成 `\n`）。 */
  text: string;
  lines: string[];
}

export interface ReportArrow {
  elementId: string;
  label: string;
  /** R5 的四态文案；未转义，导出时再转义。 */
  text: string;
}

export interface ReportTerm {
  termId: string;
  name: string;
  /** 导出时括号附上的第一条纯 ASCII 英文别名；没有为 null。 */
  alias: string | null;
  /** 词条库未加载 / id 已不存在。 */
  missing: boolean;
}

/** 节 / 小节共有的直属内容（不含子小节）。 */
export interface ReportSectionContent {
  note: string;
  images: ReportImage[];
  texts: ReportText[];
  arrows: ReportArrow[];
  terms: ReportTerm[];
}

/** 小节 = 子容器（07 §5）：只有直属内容，不会再有下一层。 */
export interface ReportSubsection extends ReportSectionContent {
  containerId: string;
  title: string;
  /** 小节号，如 `1.1.1`。 */
  number: string;
  /** 直属内容为空（备注/图/文/标注/词条全空）。 */
  isEmpty: boolean;
}

/** 节 = 顶层容器；父内容在子小节之前。 */
export interface ReportSection extends ReportSectionContent {
  containerId: string;
  title: string;
  /** 节号，如 `1.1`。 */
  number: string;
  /** 子容器小节，按 order；只在有子时非空。 */
  subsections: ReportSubsection[];
  /** 直属内容与子小节都为空。 */
  isEmpty: boolean;
}

export interface ReportChapter {
  categoryId: string;
  /** 章号，从 1 开始（只数启用类别）。 */
  number: number;
  title: string;
  kind: CategoryKind;
  /** 章标题括号里的类型：角色为服装套/动作条目，奇物为当前品类的预设名。 */
  kindLabel: string;
  typeLabel: string | null;
  progress: ChecklistProgress;
  sections: ReportSection[];
  /** 未勾项名称，按清单顺序。 */
  uncheckedItemNames: string[];
  /** 未勾项为空（含空清单）即视为已拆完。 */
  done: boolean;
}

export interface ReportUnarchivedCounts {
  image: number;
  text: number;
  arrow: number;
  termCard: number;
}

export interface ReportUnarchived {
  count: number;
  counts: ReportUnarchivedCounts;
  /** 图片元素原文件名（按画布 A8 顺序；同一文件出现两次列两次）。 */
  imageNames: string[];
}

export interface ReportHeader {
  name: string;
  /** 品类 id；旧数据缺省 `character`。 */
  kindId: string;
  /** 品类显示名（角色/场景/自定义名）。 */
  kindName: string;
  source: string;
  tags: string[];
  summary: string;
  /** 全部类别（含停用）的服装套数，与首页卡片口径一致。 */
  outfitCount: number;
  /** 全部类别（含停用）的动作条目数。 */
  actionCount: number;
  /** 全部类别数（含停用），奇物抬头用。 */
  categoryCount: number;
  /** 画布上的图片元素数（同一文件放两次算两张）。 */
  imageCount: number;
}

export interface ReportModel {
  header: ReportHeader;
  chapters: ReportChapter[];
  /** 没有未归档元素时为 null，整章不出现。 */
  unarchived: ReportUnarchived | null;
  /** categoryId 为空或指向不存在类别的容器数；停用类别的容器不算。 */
  unassignedContainerCount: number;
  /** 没有任何章节、也没有未归档元素。 */
  isEmpty: boolean;
}

export interface BuildReportInput {
  markAiInReport?: boolean;
  meta: Pick<CharacterMeta, 'name' | 'source' | 'tags' | 'summary' | 'kindId'>;
  doc: CanvasDoc;
  terms: readonly TermWithStats[];
  /** 当前品类配置；不传时对内置品类自动用内置配置，自定义品类回退 id。 */
  kind?: KindConfig | null;
}

/** 报告计算入口（纯函数；页面用 useMemo 包住，数据不变不重复算）。 */
export function buildReport({
  meta,
  doc,
  terms,
  kind,
  markAiInReport = true,
}: BuildReportInput): ReportModel {
  const elementById = new Map<string, CanvasElement>();
  for (const element of doc.elements) elementById.set(element.id, element);

  const termById = new Map<string, TermWithStats>();
  for (const term of terms) termById.set(term.id, term);

  const kindId = meta.kindId?.trim() || 'character';
  const resolvedKind =
    kind ?? createBuiltinKinds().find((item) => item.id === kindId) ?? null;

  const categories = activeCategoriesInOrder(doc.categories);
  const chapters: ReportChapter[] = categories.map((category, index) =>
    buildChapter(category, index + 1, doc, elementById, termById, markAiInReport, resolvedKind),
  );

  const unarchived = buildUnarchived(doc);
  const categoryIds = new Set(doc.categories.map((category) => category.id));
  const unassignedContainerCount = doc.containers.filter(
    (container) => !container.categoryId || !categoryIds.has(container.categoryId),
  ).length;

  return {
    header: {
      name: displayName(meta.name),
      kindId,
      kindName: resolvedKind?.name ?? defaultKindName(kindId),
      source: meta.source.trim(),
      tags: meta.tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0),
      summary: meta.summary.trim(),
      // v3：类别归属以 kindId 为准；旧数据缺省回退旧 kind，保证升级前后数字一致。
      outfitCount: doc.categories.filter((category) => categoryKindId(category) === 'outfit')
        .length,
      actionCount: doc.categories.filter((category) => categoryKindId(category) === 'action')
        .length,
      categoryCount: doc.categories.length,
      imageCount: doc.elements.filter(isImageElement).length,
    },
    chapters,
    unarchived,
    unassignedContainerCount,
    isEmpty: chapters.length === 0 && unarchived === null,
  };
}

function buildChapter(
  category: Category,
  number: number,
  doc: CanvasDoc,
  elementById: ReadonlyMap<string, CanvasElement>,
  termById: ReadonlyMap<string, TermWithStats>,
  markAiInReport: boolean,
  kind: KindConfig | null,
): ReportChapter {
  const containers = containersOfCategory(doc.containers, category.id);
  const { topLevel, childrenByParent } = groupTwoLevelContainers(containers);
  const sections = topLevel.map((container, index) => {
    const sectionNumber = `${number}.${index + 1}`;
    const children = childrenByParent.get(container.id) ?? [];
    const subsections = children.map((child, childIndex) =>
      buildSubsection(
        child,
        `${sectionNumber}.${childIndex + 1}`,
        elementById,
        termById,
        markAiInReport,
      ),
    );
    const content = buildSectionContent(
      container,
      elementById,
      termById,
      markAiInReport,
    );
    return {
      ...content,
      containerId: container.id,
      title: container.title.trim() || '未命名容器',
      number: sectionNumber,
      subsections,
      isEmpty: content.isEmpty && subsections.length === 0,
    };
  });

  const checklist = category.checklist.slice().sort((a, b) => a.order - b.order);
  const uncheckedItemNames = checklist
    .filter((item) => !item.checked)
    .map((item) => item.name.trim() || '未命名条目');

  return {
    categoryId: category.id,
    number,
    title: category.name.trim() || '未命名类别',
    kind: category.kind,
    kindLabel: categoryKindLabel(kind, category),
    typeLabel: category.typeLabel?.trim() || null,
    progress: categoryProgress(category),
    sections,
    uncheckedItemNames,
    done: uncheckedItemNames.length === 0,
  };
}

/**
 * 同类别容器分成两层（07 §3）：父必须是本类别顶层容器；坏数据（父不存在/父是子）
 * 按顶层兜底，不丢容器。排序沿用 shared/domain 的 order + title。
 */
function groupTwoLevelContainers(containers: readonly Container[]): {
  topLevel: Container[];
  childrenByParent: Map<string, Container[]>;
} {
  const byId = new Map(containers.map((container) => [container.id, container]));
  const topLevel: Container[] = [];
  const childrenByParent = new Map<string, Container[]>();
  for (const container of containers) {
    const parentId = parentIdOf(container);
    const parent = parentId ? byId.get(parentId) : undefined;
    if (parent && parentIdOf(parent) === null) {
      const siblings = childrenByParent.get(parent.id) ?? [];
      siblings.push(container);
      childrenByParent.set(parent.id, siblings);
    } else {
      topLevel.push(container);
    }
  }
  return { topLevel: sortContainers(topLevel), childrenByParent };
}

function buildSubsection(
  container: Container,
  number: string,
  elementById: ReadonlyMap<string, CanvasElement>,
  termById: ReadonlyMap<string, TermWithStats>,
  markAiInReport: boolean,
): ReportSubsection {
  const content = buildSectionContent(
    container,
    elementById,
    termById,
    markAiInReport,
  );
  return {
    ...content,
    containerId: container.id,
    title: container.title.trim() || '未命名容器',
    number,
    isEmpty: content.isEmpty,
  };
}

/** 一个容器的直属内容；子容器不会递归进来（07 §5.1）。 */
function buildSectionContent(
  container: Container,
  elementById: ReadonlyMap<string, CanvasElement>,
  termById: ReadonlyMap<string, TermWithStats>,
  markAiInReport: boolean,
): ReportSectionContent & { isEmpty: boolean } {
  const elements = elementsOfContainer(container, elementById);
  const imageElements = sortElementsForReport(elements.filter(isImageElement)).filter(isImageElement);
  const imageNumbers = new Map<string, number>();
  const images = imageElements.map((element, index) => {
    imageNumbers.set(element.id, index + 1);
    return toReportImage(element, index + 1);
  });

  const texts = sortElementsForReport(elements.filter(isTextElement))
    .filter(isTextElement)
    .filter((element) => element.text.trim().length > 0)
    .map(toReportText);

  const arrows = sortArrowsForReport(
    elements.filter(isArrowElement).filter((arrow) => arrow.label.trim().length > 0),
  ).map((arrow) => ({
    elementId: arrow.id,
    label: arrow.label.trim(),
    text:
      formatReportArrow(arrow, imageNumbers, elementById, termById) +
      (arrow.aiOrigin && markAiInReport ? '（AI）' : ''),
  }));

  const terms = buildSectionTerms(elements.filter(isTermCardElement), termById);
  const note = container.note.trim();

  return {
    note,
    images,
    texts,
    arrows,
    terms,
    isEmpty:
      note.length === 0 &&
      images.length === 0 &&
      texts.length === 0 &&
      arrows.length === 0 &&
      terms.length === 0,
  };
}

/** 章类型标签：奇物用当前品类的预设名；角色/旧数据回落原「服装套/动作条目」。 */
export function categoryKindLabel(
  kind: KindConfig | null,
  category: Pick<Category, 'kind' | 'kindId'>,
): string {
  const presetId = categoryKindId(category);
  const preset = kind?.categoryPresets.find((item) => item.id === presetId);
  if (preset) return preset.name;
  if (presetId === 'outfit' || presetId === 'action') return CATEGORY_KIND_LABELS[presetId];
  return presetId || '类别';
}

/** 容器关联的元素：按 elementIds 去重，跳过已被删除的元素（R4）。 */
function elementsOfContainer(
  container: Container,
  elementById: ReadonlyMap<string, CanvasElement>,
): CanvasElement[] {
  const seen = new Set<string>();
  const elements: CanvasElement[] = [];
  for (const elementId of container.elementIds) {
    if (seen.has(elementId)) continue;
    seen.add(elementId);
    const element = elementById.get(elementId);
    if (element) elements.push(element);
  }
  return elements;
}

function toReportImage(element: ImageElement, number: number): ReportImage {
  const originalName = element.originalName.trim();
  return {
    elementId: element.id,
    fileName: element.fileName,
    originalName,
    displayName: originalName || element.fileName,
    number,
  };
}

function toReportText(element: TextElement): ReportText {
  const text = element.text.replace(/\r\n?/g, '\n');
  return {
    elementId: element.id,
    text,
    lines: text.split('\n'),
  };
}

/** 标注（箭头）也套用 A8 的「行」口径，但比较的是箭头起点坐标（R5）。 */
export function sortArrowsForReport(
  arrows: readonly ArrowElement[],
  rowThreshold: number = REPORT_ROW_THRESHOLD,
): ArrowElement[] {
  const sorted = arrows
    .slice()
    .sort((a, b) => a.start.y - b.start.y || a.start.x - b.start.x);
  const rows: ArrowElement[][] = [];
  for (const arrow of sorted) {
    const currentRow = rows[rows.length - 1];
    if (currentRow && Math.abs(arrow.start.y - currentRow[0].start.y) <= rowThreshold) {
      currentRow.push(arrow);
    } else {
      rows.push([arrow]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.start.x - b.start.x));
}

/**
 * 箭头文案（R5）：
 * - 两端都绑定本节图片：`图 1 → 图 2：L`
 * - 只绑定起点：`图 1 →（空白）：L`
 * - 只绑定终点：`（空白）→ 图 2：L`
 * - 两端都没绑定：`标注：L`
 * - 绑定的是图片但不在本节：用原文件名；原文件名也空则 `（图片）`。
 * - 绑定文本取首行，绑定词条卡取词条名，已删除的端点按未绑定处理。
 */
export function formatReportArrow(
  arrow: ArrowElement,
  imageNumbers: ReadonlyMap<string, number>,
  elementById: ReadonlyMap<string, CanvasElement>,
  terms?: ReadonlyMap<string, TermWithStats>,
): string {
  const start = arrowEndpointLabel(arrow.startElementId, imageNumbers, elementById, terms);
  const end = arrowEndpointLabel(arrow.endElementId, imageNumbers, elementById, terms);
  const label = arrow.label.trim();
  if (start && end) return `${start} → ${end}：${label}`;
  if (start) return `${start} →（空白）：${label}`;
  if (end) return `（空白）→ ${end}：${label}`;
  return `标注：${label}`;
}

function arrowEndpointLabel(
  elementId: string | null,
  imageNumbers: ReadonlyMap<string, number>,
  elementById: ReadonlyMap<string, CanvasElement>,
  terms?: ReadonlyMap<string, TermWithStats>,
): string | null {
  if (!elementId) return null;
  const element = elementById.get(elementId);
  if (element?.type === 'text') return element.text.trim().split(/\r?\n/)[0] || '文本';
  if (element?.type === 'termCard') return terms?.get(element.termId)?.name ?? UNKNOWN_TERM_NAME;
  if (!element || !isImageElement(element)) return null;
  const number = imageNumbers.get(element.id);
  if (number !== undefined) return `图 ${number}`;
  return element.originalName.trim() || '（图片）';
}

/** 涉及词条：词条卡按 termId 去重，按名称排序；词条卡不单独成为元素条目。 */
function buildSectionTerms(
  cards: readonly TermCardElement[],
  termById: ReadonlyMap<string, TermWithStats>,
): ReportTerm[] {
  const seen = new Set<string>();
  const terms: ReportTerm[] = [];
  for (const card of cards) {
    if (seen.has(card.termId)) continue;
    seen.add(card.termId);
    const term = termById.get(card.termId);
    if (!term) {
      terms.push({
        termId: card.termId,
        name: UNKNOWN_TERM_NAME,
        alias: null,
        missing: true,
      });
      continue;
    }
    terms.push({
      termId: term.id,
      name: term.name.trim() || UNKNOWN_TERM_NAME,
      alias: pickEnglishAlias(term.aliases),
      missing: false,
    });
  }
  return terms.sort(
    (a, b) => NAME_COLLATOR.compare(a.name, b.name) || a.termId.localeCompare(b.termId),
  );
}

/**
 * 导出时括号附上的「英文别名」（任务书确认口径 5）：
 * trim 后第一条纯 ASCII 且至少含一个 ASCII 字母的别名；没有返回 null。
 */
export function pickEnglishAlias(aliases: readonly string[]): string | null {
  for (const raw of aliases) {
    const alias = raw.trim();
    if (!alias) continue;
    if (!/^[\x20-\x7E]+$/.test(alias)) continue;
    if (!/[A-Za-z]/.test(alias)) continue;
    return alias;
  }
  return null;
}

function buildUnarchived(doc: CanvasDoc): ReportUnarchived | null {
  const elements = unarchivedElements(doc);
  if (elements.length === 0) return null;
  const counts: ReportUnarchivedCounts = {
    image: 0,
    text: 0,
    arrow: 0,
    termCard: 0,
  };
  for (const element of elements) counts[element.type] += 1;
  const imageNames = sortElementsForReport(elements.filter(isImageElement))
    .filter(isImageElement)
    .map((element) => element.originalName.trim() || element.fileName);
  return { count: elements.length, counts, imageNames };
}

/** 未归档数量统计文案（预览与导出统一）。 */
export function unarchivedCountText(counts: ReportUnarchivedCounts): string {
  return `图片 ${counts.image} 张 / 文字 ${counts.text} 段 / 箭头 ${counts.arrow} 个 / 词条卡 ${counts.termCard} 张`;
}

/** 未归类容器提示文案；count 为 0 时返回 null。 */
export function unassignedContainerText(count: number): string | null {
  if (count <= 0) return null;
  return UNASSIGNED_CONTAINER_HINT.replace('{count}', String(count));
}

/** 未拆完文案：「未拆完 —— 纹样与图案、出处与考据」；全勾完为「已拆完」。 */
export function chapterChecklistText(chapter: ReportChapter): string {
  if (chapter.done) return '已拆完';
  return `未拆完 —— ${chapter.uncheckedItemNames.join('、')}`;
}

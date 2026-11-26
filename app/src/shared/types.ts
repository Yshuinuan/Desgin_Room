/**
 * 奇物收藏室 · 数据模型（唯一契约）
 *
 * 约定：
 * - 所有 id 都是字符串，由 `shared/ids` 生成，全局唯一即可，不承载语义。
 * - 所有时间都是 ISO 8601 本地时区字符串（`new Date().toISOString()`）。
 * - 逻辑坐标一律是「画布坐标」，与当前视口无关（01 §5.1）。
 * - 本文件只放类型，不放运行时逻辑，便于主进程 / 渲染层同时引用。
 */

export type Id = string;
export type IsoDateTime = string;

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** 轴对齐包围盒（画布坐标，单位同元素坐标）。 */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/* ------------------------------------------------------------------ */
/* 角色                                                                */
/* ------------------------------------------------------------------ */

/** 角色元信息，持久化在 `角色/<目录>/角色.json`（01 §8.1）。 */
export interface CharacterMeta {
  id: Id;
  /** 名字，必填，保存时去首尾空格。 */
  name: string;
  aliases: string[];
  /** 出处作品；空串表示原创。 */
  source: string;
  tags: string[];
  /** 一句话。 */
  summary: string;
  /** 封面元素 id（必须是图片元素），可空；空时取最靠左上角的图片。 */
  coverElementId: Id | null;
  note: string;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/* ------------------------------------------------------------------ */
/* 类别与清单                                                          */
/* ------------------------------------------------------------------ */

/** 类别只有两种：服装套 / 动作条目（01 §4.1、§6.2）。 */
export type CategoryKind = 'outfit' | 'action';

/** 清单条目（01 §7.2）。 */
export interface ChecklistItem {
  id: Id;
  name: string;
  checked: boolean;
  /** 一行备注，可空。 */
  note: string;
  order: number;
}

/** 类别 = 报告的一章（01 §6.2、§8.2、§8.3）。 */
export interface Category {
  id: Id;
  kind: CategoryKind;
  name: string;
  /** 类型标签；服装套与动作条目共用此字段，可空。 */
  typeLabel: string | null;
  aliases: string[];
  /** 出处说明 / 来源。 */
  sourceNote: string;
  note: string;
  /** 章序，从 1 开始。 */
  order: number;
  /** 停用后不进报告，容器与元素保留。 */
  disabled: boolean;
  checklist: ChecklistItem[];
}

/* ------------------------------------------------------------------ */
/* 容器                                                                */
/* ------------------------------------------------------------------ */

export interface RectShape {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 自由多边形，点自动闭合（最后一个点与第一个点相连）。 */
export interface PolygonShape {
  kind: 'polygon';
  points: Point[];
}

export type ContainerShape = RectShape | PolygonShape;

/** 容器 = 报告的一节（01 §6.3）。容器关联元素，不拥有元素。 */
export interface Container {
  id: Id;
  title: string;
  /** 所属类别；可空（半成品容器不进报告章节）。 */
  categoryId: Id | null;
  /** 备注，进报告时排在该节最前。 */
  note: string;
  /** 颜色编号 0–7。 */
  colorIndex: number;
  /** 节序，从 1 开始。 */
  order: number;
  shape: ContainerShape;
  /** 关联的元素 id；同一元素只出现一次。 */
  elementIds: Id[];
}

/* ------------------------------------------------------------------ */
/* 画布元素（只有四种，01 §4.3 铁律三）                                */
/* ------------------------------------------------------------------ */

export type ElementType = 'image' | 'text' | 'arrow' | 'termCard';

/** 所有元素共有的字段；x/y 为左上角画布坐标，z 越大越靠上。 */
export interface ElementBase {
  aiOrigin?: { model: string; at: IsoDateTime; confidence: number };
  id: Id;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
}

/** 图片元素：图片已拷入角色 `图片/`，这里只存入库文件名（01 §5.2、§12.4）。 */
export interface ImageElement extends ElementBase {
  type: 'image';
  /** 入库文件名，如 `领口局部-a1b2c3d4.png`。 */
  fileName: string;
  /** 原文件名，用于显示与报告。 */
  originalName: string;
  pixelWidth: number;
  pixelHeight: number;
  byteSize: number;
}

/** 文本字号档：正文 / 强调 / 批注。 */
export type TextSize = 'body' | 'emphasis' | 'annotation';
/** 文本颜色档：三选一。 */
export type TextColor = 'default' | 'accent' | 'muted';

export interface TextElement extends ElementBase {
  type: 'text';
  text: string;
  size: TextSize;
  bold: boolean;
  color: TextColor;
}

/** 箭头：直线，端点可绑定元素；标签与箭头同生共死（01 §5.2）。 */
export interface ArrowElement extends ElementBase {
  type: 'arrow';
  start: Point;
  end: Point;
  label: string;
  /** 起点绑定的元素 id；null 表示未绑定。 */
  startElementId: Id | null;
  /** 终点绑定的元素 id；null 表示未绑定。 */
  endElementId: Id | null;
  /** 线宽（画布单位，1–6）。旧数据可能缺省，运行时按 2.5 处理。 */
  strokeWidth?: number;
  /** 颜色索引 0–7（复用 CONTAINER_COLORS）。旧数据可能缺省，运行时按 4 处理。 */
  colorIndex?: number;
}

/** 词条卡：一张卡对应一个词条，卡片只存词条 id（改名自动跟随，01 §9.4）。 */
export interface TermCardElement extends ElementBase {
  type: 'termCard';
  termId: Id;
}

export type CanvasElement = ImageElement | TextElement | ArrowElement | TermCardElement;

/** `画布.json`：一个角色恰好一张画布（01 §5.1）。 */
export interface CanvasDoc {
  characterId: Id;
  categories: Category[];
  containers: Container[];
  elements: CanvasElement[];
}

/* ------------------------------------------------------------------ */
/* 词条                                                                */
/* ------------------------------------------------------------------ */

export type TermKind = 'garmentPart' | 'outfitSet' | 'action' | 'material' | 'pattern' | 'other';

/** 词条参考图：入库文件名 + 原文件名（R4）。 */
export interface TermReferenceImage {
  fileName: string;
  originalName: string;
}

/** 词条，持久化在 `词条/<可读名>-<id8>.json`（01 §9.2）。 */
export interface Term {
  id: Id;
  /** 名称全局唯一（NFKC + 去首尾空格 + 忽略大小写，R10）。 */
  name: string;
  aliases: string[];
  kind: TermKind;
  summary: string;
  /** 要点，一行一条。 */
  points: string[];
  images: TermReferenceImage[];
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** 词条 + 渲染层需要的引用统计（引用数按画布上的词条卡数量算，01 §9.4）。 */
export interface TermWithStats extends Term {
  referenceCount: number;
}

/** 词条引用位置：角色 > 类别 > 容器（容器为空即未归档）。 */
export interface TermReferenceLocation {
  characterId: Id;
  characterName: string;
  categoryId: Id | null;
  categoryName: string | null;
  containerId: Id | null;
  containerTitle: string | null;
  elementId: Id;
}

/** 词条引用扫描结果：`count` 按画布上的词条卡计数；`references` 按容器位置展开（一张卡在两个容器里会有两行）。 */
export interface TermReferenceScan {
  count: number;
  references: TermReferenceLocation[];
}

/* ------------------------------------------------------------------ */
/* 模板 / 设置 / 摘要                                                  */
/* ------------------------------------------------------------------ */

export interface TemplateItem {
  name: string;
  order: number;
}

/** 模板持久化在 `模板/服装.json`、`模板/动作.json`。 */
export interface ChecklistTemplate {
  kind: CategoryKind;
  items: TemplateItem[];
}

/** 面向渲染层的设置；凭据仅在主进程的磁盘设置中保存。 */
export interface AppSettings {
  ai: import('./ai').AiSettings & { hasKey: boolean };
  dataVersion: number;
  schemaVersion: number;
  createdAt: IsoDateTime;
}

/** 角色墙卡片需要的摘要（R3、01 §11.1）。 */
export interface CharacterSummary {
  id: Id;
  name: string;
  source: string;
  tags: string[];
  summary: string;
  /** 实际生效的封面元素 id（显式封面无效时回退到最左上角的图片）。 */
  coverElementId: Id | null;
  /** 封面图 URL（`qws://character/<id>/<文件名>`），无图为 null。 */
  coverUrl: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  outfitCount: number;
  actionCount: number;
  /** 类别总数（含停用）。 */
  categoryCount: number;
  /** 总拆解进度 0–100（A1）。 */
  progress: number;
  unarchivedCount: number;
  elementCount: number;
}

/** 类别进度。 */
export interface ChecklistProgress {
  checked: number;
  total: number;
  /** 向下取整的百分比，0–100。 */
  percent: number;
}

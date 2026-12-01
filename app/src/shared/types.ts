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
/* 收藏品（旧称「角色」）                                              */
/* ------------------------------------------------------------------ */

/**
 * 收藏品元信息，持久化在 `收藏品/<目录>/收藏品.json`（01 §8.1；06 §3.4）。
 * 类型名保留 `CharacterMeta`，避免渲染层大面积改名。
 */
export interface CharacterMeta {
  id: Id;
  /** 品类 id；schema v3 起必写，旧数据缺省按 `character` 处理。 */
  kindId?: string;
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
/* 品类配置（06 §3.2、§5.5）                                           */
/* ------------------------------------------------------------------ */

export type KindStructure = 'strict' | 'loose';

/** 品类里的预设类别；`id` 同时是 `Category.kindId` 的取值（06 §5.5）。 */
export interface CategoryPreset {
  id: string;
  name: string;
  /** 清单模板条目名；新建类别时复制成 ChecklistItem。 */
  checklist: string[];
}

/** 品类里的词条类型；`id` 全局唯一，建议按品类命名空间（如 `scene.lighting`）。 */
export interface TermKindOption {
  id: string;
  label: string;
}

/** 品类配置。`品类.json` 的 kinds 元素（06 §5.5）。 */
export interface KindConfig {
  id: string;
  name: string;
  structure: KindStructure;
  builtIn: boolean;
  categoryPresets: CategoryPreset[];
  termKinds: TermKindOption[];
  /** 识别提示词；空串表示使用通用兜底。 */
  aiPrompt: string;
  /** 提示词版本；改提示词自动 +1，缓存按品类失效（05 §9/§10、06 §7）。 */
  promptVersion: number;
}

/** `品类.json` 根结构。 */
export interface KindsConfig {
  version: number;
  kinds: KindConfig[];
}

/* ------------------------------------------------------------------ */
/* 类别与清单                                                          */
/* ------------------------------------------------------------------ */

/** 旧类别类型；v3 起只作兼容占位，权威字段是 `Category.kindId`。 */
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
  /**
   * @deprecated v3 起权威字段是 `kindId`。保留仅为渲染层过渡；P2c 必须切到 `kindId`。
   * 非角色品类的类别暂填 `'outfit'` 作占位（不能用它判断品类）。
   */
  kind: CategoryKind;
  /** 指向所属品类的 `categoryPresets[].id`；旧数据缺省等于 `kind`。 */
  kindId?: string;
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
  /**
   * 父容器 id（07 §3）：缺省/null = 顶层容器；指向的必须是同类别顶层容器，最多两层。
   * 交互（树/画布/报告编号）由 P2d/P5c 做；P0c 只保证存储与校验。
   */
  parentId?: Id | null;
  /** 备注，进报告时排在该节最前。 */
  note: string;
  /** 颜色编号 0–7。 */
  colorIndex: number;
  /** 同一父级内的节序，从 1 开始。 */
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

/**
 * 词条类型 id。v3 起放宽为字符串：旧六值是 `'garmentPart' | 'outfitSet' | 'action' |
 * 'material' | 'pattern' | 'other'`，新品类用 `termKinds[].id`（如 `scene.lighting`）。
 */
export type TermKind = string;
/** 旧六值（显示名仍保留在 TERM_KIND_LABELS）。 */
export type LegacyTermKind =
  | 'garmentPart'
  | 'outfitSet'
  | 'action'
  | 'material'
  | 'pattern'
  | 'other';

/** 词条参考图：入库文件名 + 原文件名 + 可选入库时间（08 §3.3）。 */
export interface TermReferenceImage {
  fileName: string;
  originalName: string;
  /** 这张图归到该词条的时间；旧数据缺失合法，缺失时图库用文件 mtime 兜底。 */
  addedAt?: IsoDateTime;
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

/** v1 → v3 迁移记录，写进 `设置.json`，供 P6c 展示备份路径。 */
export interface MigrationRecord {
  at: IsoDateTime;
  fromSchema: number;
  /** `角色-v1备份` 的实际目录名（可能带 -2 后缀）。 */
  backupDir: string;
  copiedCount: number;
}

/** 面向渲染层的设置；凭据仅在主进程的磁盘设置中保存。 */
export interface AppSettings {
  ai: import('./ai').AiSettings & { hasKey: boolean };
  dataVersion: number;
  schemaVersion: number;
  /** 品类配置版本；v3 为 1。 */
  kindsVersion?: number;
  /** 旧数据迁移记录（只写一次，迁移成功时）。 */
  migration?: MigrationRecord;
  createdAt: IsoDateTime;
}

/** 收藏品卡片需要的摘要（R3、01 §11.1；06 §6.1）。 */
export interface CharacterSummary {
  id: Id;
  /** 品类 id；schema v3 起有值。 */
  kindId?: string;
  /** 品类显示名，来自 `品类.json`（数据里只存 kindId）。 */
  kindName?: string;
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

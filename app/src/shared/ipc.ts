/**
 * IPC 契约（R7 §7.1）：主进程 / 预加载 / 渲染层三方共用。
 *
 * 所有 IPC 调用统一返回 `ApiResult<T>`：
 * - 成功：`{ ok: true, data: T }`
 * - 失败：`{ ok: false, error: { code, message, detail? } }`
 */

import type { Recognition, SettingsUpdate } from './ai';
import type {
  AppSettings,
  CanvasDoc,
  CategoryPreset,
  CharacterMeta,
  CharacterSummary,
  ChecklistTemplate,
  Id,
  KindConfig,
  KindStructure,
  MigrationRecord,
  Term,
  TermKind,
  TermKindOption,
  TermReferenceImage,
  TermReferenceLocation,
  TermWithStats,
} from './types';

export type ApiErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'DUPLICATE_NAME'
  | 'IN_USE'
  | 'PARSE_ERROR'
  | 'VALIDATION_ERROR'
  | 'IO_ERROR'
  | 'UNSUPPORTED_FORMAT'
  | 'DATA_ROOT_UNAVAILABLE'
  | 'UNKNOWN';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  detail?: unknown;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export interface AppInfo {
  dataRoot: string;
  /** 数据目录是否可写；不可写时所有写操作会被拒绝。 */
  writable: boolean;
  dataVersion: number;
  schemaVersion: number;
  /** 品类配置版本（v3 为 1）。 */
  kindsVersion?: number;
  /** 旧数据迁移备份目录（不存在时为 null）。 */
  backupDir?: string | null;
  /** 迁移记录（仅迁移成功的一次有值）。 */
  migration?: MigrationRecord | null;
  appVersion: string;
  electronVersion: string;
  platform: string;
}

/* ---------------------------------- 图片 --------------------------------- */

export interface ImportTargetCharacter {
  kind: 'character';
  characterId: Id;
}

export interface ImportTargetTerm {
  kind: 'term';
}

export type ImportTarget = ImportTargetCharacter | ImportTargetTerm;

/** 主进程通过文件对话框选出的原始文件；字节交给渲染层量像素尺寸。 */
export interface PickedImageFile {
  originalName: string;
  byteSize: number;
  bytes: ArrayBuffer;
}

export interface ImagePickResult {
  canceled: boolean;
  files: PickedImageFile[];
}

export interface ImportImagePayload {
  originalName: string;
  bytes: ArrayBuffer;
  pixelWidth: number;
  pixelHeight: number;
}

export interface ImportedImage {
  /** 入库文件名（含内容哈希前 8 位）。 */
  fileName: string;
  originalName: string;
  pixelWidth: number;
  pixelHeight: number;
  byteSize: number;
  /** 单张超过 20MB 时为 true；仍允许入库（R8）。 */
  oversize: boolean;
  /** 可直接放到 <img src> 的 `qws://` URL。 */
  url: string;
}

/* ---------------------------------- 收藏品 -------------------------------- */

export interface CreateCharacterInput {
  name: string;
  /** 品类 id；缺省 `character`（兼容旧渲染层调用）。 */
  kindId?: string;
  source?: string;
  aliases?: string[];
  tags?: string[];
  summary?: string;
  note?: string;
}

/* ---------------------------------- 品类 --------------------------------- */

export interface CreateKindInput {
  name: string;
  /** 内置五类不允许新建；自定义默认 loose。 */
  structure?: KindStructure;
  categoryPresets?: CategoryPreset[];
  termKinds?: TermKindOption[];
  aiPrompt?: string;
}

export interface UpdateKindInput {
  id: string;
  /** 只允许改显示名 / 预设 / 词条类型 / 提示词；id、builtIn、structure 不可改。 */
  name?: string;
  categoryPresets?: CategoryPreset[];
  termKinds?: TermKindOption[];
  aiPrompt?: string;
  /** 不传且提示词有变时自动 +1。 */
  promptVersion?: number;
}

export interface KindsApi {
  list(): Promise<ApiResult<KindConfig[]>>;
  create(input: CreateKindInput): Promise<ApiResult<KindConfig>>;
  update(input: UpdateKindInput): Promise<ApiResult<KindConfig>>;
  remove(kindId: Id): Promise<ApiResult<null>>;
}

export interface CharacterBundle {
  meta: CharacterMeta;
  doc: CanvasDoc;
}

/**
 * 读取失败的角色目录（R5）：`characters.list()` 会跳过它以保证首页可用，
 * 这里把失败项显式交给 P4 展示；修复只能由用户手工改文件，应用不覆盖原文件。
 */
export interface CharacterFolderFailure {
  /** 角色目录名（不是完整路径）。 */
  folder: string;
  /** 目录绝对路径，仅用于展示。 */
  path: string;
  message: string;
}

export interface SaveCharacterPayload {
  meta: CharacterMeta;
  doc: CanvasDoc;
}

export interface SaveResult {
  savedAt: string;
}

/* ---------------------------------- 词条 --------------------------------- */

export interface TermInput {
  /** 不传表示新建。 */
  id?: Id;
  name: string;
  aliases?: string[];
  kind?: TermKind;
  summary?: string;
  points?: string[];
  images?: TermReferenceImage[];
}

export interface TermSaveResult {
  term: Term;
  created: boolean;
}

export interface TermReferencesResult {
  /** 引用数按画布上的词条卡数量算。 */
  count: number;
  /** 按容器位置展开，可能比 count 多。 */
  references: TermReferenceLocation[];
}

/* ------------------------------- 词条图库（08） ------------------------------ */

export interface ImageLibraryReference {
  termId: Id;
  termName: string;
}

/** 图库的一张图：磁盘文件 ∪ 词条引用（missing 时没有磁盘文件）。 */
export interface ImageLibraryItem {
  fileName: string;
  originalName: string;
  /** 词条引用了但磁盘上不存在。 */
  missing: boolean;
  sizeBytes?: number;
  /** 文件系统修改时间（ISO）。 */
  mtime?: string;
  /** 引用它的词条里最大的 addedAt；都没有时用 mtime。 */
  addedAt?: string;
  references: ImageLibraryReference[];
  /** 磁盘存在时给懒加载缩略图 URL；missing 为 null。 */
  thumbnailUrl: string | null;
}

export interface ImageLibraryResult {
  images: ImageLibraryItem[];
  orphanCount: number;
}

export interface AssignImagesInput {
  fileNames: string[];
  termIds: Id[];
  /**
   * 可选：fileName → 原文件名（P3d 从 import 结果带过来）。
   * 缺省回退：已有引用的 originalName → fileName。
   */
  originalNames?: Record<string, string>;
}

export interface AssignImagesTermResult {
  term: Term;
  /** 本次新加进去的 fileName。 */
  added: string[];
  /** 已经关联过、跳过的 fileName。 */
  skipped: string[];
}

export interface AssignImagesResult {
  updated: AssignImagesTermResult[];
  addedCount: number;
  skippedCount: number;
}

export interface RemoveImageInput {
  termId: Id;
  fileName: string;
}

export interface RemoveImageResult {
  removed: boolean;
  term: Term;
}

export interface DeleteImagesInput {
  fileNames: string[];
}

export interface DeleteImagesFailure {
  fileName: string;
  message: string;
}

export interface DeleteImagesResult {
  /** 实际删掉的原图文件名。 */
  deleted: string[];
  /** 请求删除时磁盘上已经不存在的文件名（引用仍会被清掉）。 */
  missing: string[];
  failures: DeleteImagesFailure[];
}

/** 词条图库数据能力（P3d 用；QwsApi.terms 上对应方法为可选以兼容旧测试桩）。 */
export interface TermGalleryApi {
  imageLibrary(): Promise<ApiResult<ImageLibraryResult>>;
  assignImages(input: AssignImagesInput): Promise<ApiResult<AssignImagesResult>>;
  removeImage(input: RemoveImageInput): Promise<ApiResult<RemoveImageResult>>;
  deleteImages(input: DeleteImagesInput): Promise<ApiResult<DeleteImagesResult>>;
}

/* ---------------------------------- 导出 --------------------------------- */

export interface WriteReportImage {
  /** 角色 `图片/` 下的入库文件名。 */
  fileName: string;
  /** 导出到 `assets/` 时使用的文件名。 */
  exportName: string;
}

export interface WriteReportInput {
  characterId: Id;
  directory: string;
  fileName: string;
  markdown: string;
  images: WriteReportImage[];
}

export interface WriteReportResult {
  path: string;
  imageCount: number;
  missingImages: string[];
}

export interface FlushDonePayload {
  requestId: string;
  /** 渲染层落盘失败时的可读信息；成功时缺省。 */
  error?: string;
}

/* ---------------------------------- API --------------------------------- */

export interface QwsApi {
  app: {
    getInfo(): Promise<ApiResult<AppInfo>>;
    openDataRoot(): Promise<ApiResult<null>>;
    /**
     * 主进程在关闭窗口 / 退出前请求落盘（R6）。渲染层应在此强制落盘并 resolve。
     * 返回取消监听的函数。
     */
    onFlushRequest(handler: () => Promise<void> | void): () => void;
  };
  characters: {
    /** 收藏品列表；传 kindId 时只返回该品类（P4c 两个页签用）。 */
    list(kindId?: Id): Promise<ApiResult<CharacterSummary[]>>;
    /** 只读：本次扫描中无法读取的收藏品目录（R5 失败卡片）。 */
    listFailures(): Promise<ApiResult<CharacterFolderFailure[]>>;
    /** 在系统文件管理器中显示收藏品目录；只接受目录名，主进程会校验仍在数据根内。 */
    revealFolder(folder: string): Promise<ApiResult<null>>;
    create(input: CreateCharacterInput): Promise<ApiResult<CharacterBundle>>;
    load(characterId: Id): Promise<ApiResult<CharacterBundle>>;
    save(characterId: Id, payload: SaveCharacterPayload): Promise<ApiResult<SaveResult>>;
    remove(characterId: Id): Promise<ApiResult<null>>;
  };
  /**
   * 品类配置 CRUD（06 §5.5）。
   * 注：类型上保持可选，避免破坏既有渲染层测试的 QwsApi 字面量；
   * 实际 preload 一定提供，调用方按 `window.qws.kinds` 存在性处理或使用 `kindsApi` 助手。
   */
  kinds?: KindsApi;
  images: {
    pick(target: ImportTarget): Promise<ApiResult<ImagePickResult>>;
    importImage(target: ImportTarget, payload: ImportImagePayload): Promise<ApiResult<ImportedImage>>;
  };
  terms: {
    list(): Promise<ApiResult<TermWithStats[]>>;
    save(input: TermInput): Promise<ApiResult<TermSaveResult>>;
    remove(termId: Id): Promise<ApiResult<null>>;
    references(termId: Id): Promise<ApiResult<TermReferencesResult>>;
    importImage(payload: ImportImagePayload): Promise<ApiResult<ImportedImage>>;
    /** 词条图库（08）：可选，P3d 用 requireTermGalleryApi 取。 */
    imageLibrary?(): Promise<ApiResult<ImageLibraryResult>>;
    assignImages?(input: AssignImagesInput): Promise<ApiResult<AssignImagesResult>>;
    removeImage?(input: RemoveImageInput): Promise<ApiResult<RemoveImageResult>>;
    deleteImages?(input: DeleteImagesInput): Promise<ApiResult<DeleteImagesResult>>;
  };
  templates: {
    getAll(): Promise<ApiResult<ChecklistTemplate[]>>;
    save(template: ChecklistTemplate): Promise<ApiResult<ChecklistTemplate>>;
  };
  ai: {
    recognize(characterId: string, elementId: string, refresh: boolean): Promise<ApiResult<Recognition>>;
    cancel(characterId: string, elementId: string): Promise<ApiResult<null>>;
  };
  settings: {
    save(input: SettingsUpdate): Promise<ApiResult<AppSettings>>;
    get(): Promise<ApiResult<AppSettings>>;
  };
  export: {
    chooseDirectory(): Promise<ApiResult<string | null>>;
    writeReport(input: WriteReportInput): Promise<ApiResult<WriteReportResult>>;
  };
}

/** 取品类 API；旧 preload / 测试桩没有该命名空间时给可读错误。 */
export function requireKindsApi(api: QwsApi): KindsApi {
  if (!api.kinds) throw new Error('当前预加载未提供品类配置接口，请更新到 v3');
  return api.kinds;
}

/** 取词条图库 API；旧 preload / 测试桩没有这些方法时给可读错误。 */
export function requireTermGalleryApi(api: QwsApi): TermGalleryApi {
  const terms = api.terms;
  if (!terms.imageLibrary || !terms.assignImages || !terms.removeImage || !terms.deleteImages) {
    throw new Error('当前预加载未提供词条图库接口，请更新到 2.1');
  }
  return {
    imageLibrary: () => terms.imageLibrary!(),
    assignImages: (input) => terms.assignImages!(input),
    removeImage: (input) => terms.removeImage!(input),
    deleteImages: (input) => terms.deleteImages!(input),
  };
}

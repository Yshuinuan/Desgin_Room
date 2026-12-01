/** 全局常量与中文文案映射。渲染层与主进程共用，禁止出现魔法字符串。 */

import type { CategoryKind, ElementType, TextColor, TextSize } from './types';

export const APP_NAME = '奇物收藏室';

/** 数据版本号：写进 `设置.json`，以后升级老数据靠它（01 §12.3）。 */
export const DATA_VERSION = 3;
export const SCHEMA_VERSION = 3;
/** `品类.json` 的结构版本（06 §5.5）。 */
export const KINDS_VERSION = 1;

/* 数据根下的固定名字（R2、01 §12.2；06 §8.1） */
export const DIR_COLLECTIONS = '收藏品';
/** 兼容旧 import；v3 起指向 `收藏品/`。 */
export const DIR_CHARACTERS = DIR_COLLECTIONS;
export const DIR_LEGACY_CHARACTERS = '角色';
export const DIR_LEGACY_BACKUP = '角色-v1备份';
export const DIR_TERMS = '词条';
export const DIR_IMAGES = '图片';
/** 词条图片池的缩略图缓存目录（08 §3.4；不参与待归类扫描）。 */
export const DIR_THUMBNAILS = '缩略图';
/** 词条图片池的原始文件名 sidecar（P0e；不是图片，不参与图库扫描）。 */
export const FILE_TERM_IMAGE_NAMES = '原始名.json';
/** 旧模板目录：只读合并用，v3 起不再作为数据源。 */
export const DIR_TEMPLATES = '模板';
export const DIR_EXPORTS = '导出';
export const FILE_SETTINGS = '设置.json';
export const FILE_KINDS = '品类.json';
export const FILE_COLLECTION = '收藏品.json';
/** 兼容旧 import；v3 起指向 `收藏品.json`。 */
export const FILE_CHARACTER = FILE_COLLECTION;
export const FILE_LEGACY_CHARACTER = '角色.json';
export const FILE_CANVAS = '画布.json';
export const TEMPLATE_FILES: Record<CategoryKind, string> = {
  outfit: '服装.json',
  action: '动作.json',
};

/** 自定义图片协议（R9）。 */
export const QWS_SCHEME = 'qws';
export const EXPORT_ASSETS_DIR = 'assets';

/* 数值口径 */
export const UNDO_LIMIT = 50;
export const AUTOSAVE_DEBOUNCE_MS = 1000;
export const FLUSH_TIMEOUT_MS = 2000;
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 4;
export const ZOOM_STEP = 1.2;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_NAME_LENGTH = 40;
export const MAX_KIND_NAME_LENGTH = 40;
export const MAX_TERM_KIND_ID_LENGTH = 64;
export const REPORT_ROW_THRESHOLD = 32;
export const CONTAINER_COLOR_COUNT = 8;
export const ALLOWED_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif'] as const;
/**
 * 能稳定走 Electron nativeImage 生成缩略图的格式（08 §3.4）。
 * 2.1 真机实测：png/jpg 可解码缩放；webp/gif 的 nativeImage 结果为空，保持不返回 URL。
 */
export const THUMBNAIL_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg'] as const;
export const THUMBNAIL_MAX_EDGE = 320;
export const THUMBNAIL_JPEG_QUALITY = 80;
/** 同时生成缩略图的上限，避免一屏懒加载时一次性解码过多原图。 */
export const THUMBNAIL_CONCURRENCY = 2;

export const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

/* 中文文案 */
export const CATEGORY_KIND_LABELS: Record<CategoryKind, string> = {
  outfit: '服装套',
  action: '动作条目',
};

export const ELEMENT_TYPE_LABELS: Record<ElementType, string> = {
  image: '图片',
  text: '文本',
  arrow: '箭头',
  termCard: '词条卡',
};

/** 词条类型显示名。v3 起 kind 是任意字符串；未知 id 由调用方回退「其他」。 */
export const TERM_KIND_LABELS: Record<string, string> = {
  garmentPart: '服装部件',
  outfitSet: '成套穿搭',
  action: '动作',
  material: '材质与质感',
  pattern: '纹样与图案',
  other: '其他',
};

/** 旧六值（迁移 / 兼容校验用）。 */
export const LEGACY_TERM_KIND_IDS = [
  'garmentPart',
  'outfitSet',
  'action',
  'material',
  'pattern',
  'other',
] as const;

export const TERM_KIND_ORDER: string[] = [...LEGACY_TERM_KIND_IDS];

export const TEXT_SIZE_LABELS: Record<TextSize, string> = {
  body: '正文',
  emphasis: '强调',
  annotation: '批注',
};

export const TEXT_COLOR_LABELS: Record<TextColor, string> = {
  default: '默认',
  accent: '强调',
  muted: '弱化',
};

/** 服装套类型标签建议值（用户可自填，空 = 未填）。 */
export const OUTFIT_TYPE_SUGGESTIONS = [
  '默认',
  '战斗',
  '礼服',
  '日常',
  '泳装',
  '校服',
  '古装',
  '幻想',
] as const;

/** 动作条目类型标签建议值（用户可自填，空 = 未填）。 */
export const ACTION_TYPE_SUGGESTIONS = [
  '站姿',
  '坐姿',
  '行走奔跑',
  '战斗',
  '日常',
  '情绪',
] as const;

/** 容器八色板：索引与 `Container.colorIndex` 对应（0–7）。 */
export const CONTAINER_COLORS = [
  '#b4544a',
  '#c28a2e',
  '#6f8b3f',
  '#3f8a78',
  '#3f6f9e',
  '#6b5b95',
  '#a45a7e',
  '#6f6a63',
] as const;

/** 默认服装清单 10 项（01 §7.5）。 */
export const DEFAULT_OUTFIT_CHECKLIST = [
  '整体剪影',
  '分层',
  '部件清单',
  '材质与质感',
  '纹样与图案',
  '配色',
  '配饰与道具',
  '结构线与接缝',
  '穿脱与可动性',
  '出处与考据',
] as const;

/** 默认动作清单 8 项（01 §7.6）。 */
export const DEFAULT_ACTION_CHECKLIST = [
  '动态线与重心',
  '骨架与关节角度',
  '透视与体块',
  '受力点与支撑',
  '速度线与残影',
  '手部与握持',
  '镜头与构图',
  '情绪与叙事',
] as const;

/** IPC 通道名；preload 是沙箱单文件，会把字面量内联一份，`preload/channels.test.ts` 负责对齐。 */
export const IPC_CHANNELS = {
  appGetInfo: 'qws:app:get-info',
  appOpenDataRoot: 'qws:app:open-data-root',
  appFlushRequest: 'qws:app:flush-request',
  appFlushDone: 'qws:app:flush-done',
  charactersList: 'qws:characters:list',
  charactersListFailures: 'qws:characters:list-failures',
  charactersRevealFolder: 'qws:characters:reveal-folder',
  charactersCreate: 'qws:characters:create',
  charactersLoad: 'qws:characters:load',
  charactersSave: 'qws:characters:save',
  charactersRemove: 'qws:characters:remove',
  imagesPick: 'qws:images:pick',
  imagesImport: 'qws:images:import',
  termsList: 'qws:terms:list',
  termsSave: 'qws:terms:save',
  termsRemove: 'qws:terms:remove',
  termsReferences: 'qws:terms:references',
  termsImportImage: 'qws:terms:import-image',
  termsImageLibrary: 'qws:terms:image-library',
  termsAssignImages: 'qws:terms:assign-images',
  termsRemoveImage: 'qws:terms:remove-image',
  termsDeleteImages: 'qws:terms:delete-images',
  kindsList: 'qws:kinds:list',
  kindsCreate: 'qws:kinds:create',
  kindsUpdate: 'qws:kinds:update',
  kindsRemove: 'qws:kinds:remove',
  templatesGetAll: 'qws:templates:get-all',
  templatesSave: 'qws:templates:save',
  settingsSave: 'qws:settings:save',
  aiRecognize: 'qws:ai:recognize',
  aiCancel: 'qws:ai:cancel',
  settingsGet: 'qws:settings:get',
  exportChooseDirectory: 'qws:export:choose-directory',
  exportWriteReport: 'qws:export:write-report',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

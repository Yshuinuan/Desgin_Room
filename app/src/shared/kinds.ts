/**
 * 品类配置（06 §3–§5）：内置五类、预设类别/清单、词条类型、AI 提示词与纯查询助手。
 *
 * 约定：
 * - 数据里只存 `kindId`，显示名从配置读，改品类名不需要批量改数据。
 * - 非角色品类的 `Category.kind` 旧字段填 `'outfit'` 占位（P2c 必须切到 `kindId`）。
 * - 词条类型 id 全局唯一；旧六值原样保留（见 constants.LEGACY_TERM_KIND_IDS）。
 */

import {
  DEFAULT_ACTION_CHECKLIST,
  DEFAULT_OUTFIT_CHECKLIST,
  KINDS_VERSION,
  LEGACY_TERM_KIND_IDS,
  MAX_KIND_NAME_LENGTH,
  MAX_TERM_KIND_ID_LENGTH,
  TERM_KIND_LABELS,
} from './constants';
import { createId } from './ids';
import type {
  Category,
  CategoryKind,
  CategoryPreset,
  KindConfig,
  KindsConfig,
  KindStructure,
  TermKindOption,
} from './types';

/* ------------------------------------------------------------------ */
/* 预设清单（06 §5）                                                   */
/* ------------------------------------------------------------------ */

const SCENE_CHECKLIST = [
  '构图与镜头',
  '前中后景层次',
  '体块与透视',
  '建筑与地形构件',
  '材质与年代感',
  '光源与色调',
  '氛围与天气',
  '可互动元素',
];

const OBJECT_CHECKLIST = [
  '整体形制',
  '部件与连接',
  '材质与工艺',
  '纹饰与符号',
  '磨损与使用痕迹',
  '尺寸参照',
  '出处与功能',
];

const VEHICLE_CHECKLIST = [
  '整体轮廓',
  '结构分件',
  '动力与传动',
  '轮组与推进',
  '涂装与编号',
  '座舱与内饰',
  '比例参照',
  '使用痕迹',
];

const ARCHITECTURE_CHECKLIST = [
  '体量与风格',
  '立面构成',
  '屋顶与檐口',
  '门窗与开口',
  '结构与柱式',
  '材质与砌法',
  '装饰纹样',
  '环境关系',
];

/* ------------------------------------------------------------------ */
/* 词条类型                                                            */
/* ------------------------------------------------------------------ */

const LEGACY_TERM_KINDS: TermKindOption[] = LEGACY_TERM_KIND_IDS.map((id) => ({
  id,
  label: TERM_KIND_LABELS[id],
}));

const SCENE_TERM_KINDS: TermKindOption[] = [
  { id: 'scene.structure', label: '建筑构件' },
  { id: 'scene.terrain', label: '地形' },
  { id: 'scene.vegetation', label: '植被' },
  { id: 'scene.lighting', label: '光效' },
  { id: 'scene.material', label: '材质与质感' },
  { id: 'scene.pattern', label: '纹样与图案' },
  { id: 'scene.other', label: '其他' },
];

const OBJECT_TERM_KINDS: TermKindOption[] = [
  { id: 'object.part', label: '器物部件' },
  { id: 'object.craft', label: '材质与工艺' },
  { id: 'object.motif', label: '纹饰与符号' },
  { id: 'object.wear', label: '磨损' },
  { id: 'object.other', label: '其他' },
];

const VEHICLE_TERM_KINDS: TermKindOption[] = [
  { id: 'vehicle.structure', label: '结构件' },
  { id: 'vehicle.power', label: '动力' },
  { id: 'vehicle.wheels', label: '轮组与推进' },
  { id: 'vehicle.paint', label: '涂装' },
  { id: 'vehicle.interior', label: '内饰' },
  { id: 'vehicle.other', label: '其他' },
];

const ARCHITECTURE_TERM_KINDS: TermKindOption[] = [
  { id: 'architecture.mass', label: '体量' },
  { id: 'architecture.facade', label: '立面' },
  { id: 'architecture.roof', label: '屋顶' },
  { id: 'architecture.openings', label: '门窗与开口' },
  { id: 'architecture.structure', label: '结构' },
  { id: 'architecture.material', label: '材质与砌法' },
  { id: 'architecture.decoration', label: '装饰' },
  { id: 'architecture.other', label: '其他' },
];

/* ------------------------------------------------------------------ */
/* AI 提示词                                                            */
/* ------------------------------------------------------------------ */

/**
 * 05 §5.2 的 8 条约束 + 品类识别目标。提示词里写死 termKinds id，模型输出的 type
 * 就能直接落成词条类型；解析器接受当前品类 termKinds + 旧六值，其余归 other。
 */
export function buildKindPrompt(
  termKinds: readonly TermKindOption[],
  target: string,
  exclude = '',
): string {
  const types = termKinds.map((item) => item.id).join(' / ') || 'other';
  return [
    `分析这张图片，${target}。${exclude ? `${exclude}。` : ''}`,
    '只输出 JSON，不要 Markdown 代码块、不要解释文字。',
    '结构固定为 {"labels":[...]}。',
    '每条包含 name（通用词，不许带角色名、不许带「她的」「这个」）、type、bbox、note、confidence。',
    `type 只能是：${types}。`,
    'bbox = [x, y, w, h]，全部归一化到 0–1，原点在左上角。',
    '一张图给 5–20 条，没有细节就给 5 条，不要硬凑。',
    '只标与该品类拆解有关的东西，忽略无关背景与人物。',
    '不确定就给低 confidence，不要瞎给高值。',
  ].join('');
}

const BUILTIN_PROMPT_TARGETS: Record<string, { target: string; exclude: string }> = {
  character: {
    target: '标出服装构成、材质、纹样、动作姿势相关的要素',
    exclude: '不要标背景',
  },
  scene: {
    target: '标出建筑构件、地形、植被、光源方向、前中后景分层',
    exclude: '不要标人物',
  },
  object: {
    target: '标出形制、部件、纹饰、材质、磨损',
    exclude: '不要标持握的手',
  },
  vehicle: {
    target: '标出结构分件、轮组与推进、涂装标识、座舱',
    exclude: '不要标驾驶员',
  },
  architecture: {
    target: '标出体量、立面开间、屋顶、门窗、柱式、材质砌法',
    exclude: '',
  },
};

/** 自定义品类的通用兜底提示词（仍带 8 条约束，否则 JSON/bbox 不可解析）。 */
export function genericKindPrompt(kind: Pick<KindConfig, 'termKinds'>): string {
  return buildKindPrompt(kind.termKinds, '识别这张图里可以拆解的结构要素');
}

/** 运行时提示词：品类配置为空 → 通用兜底。 */
export function resolveKindPrompt(kind: Pick<KindConfig, 'termKinds' | 'aiPrompt'>): string {
  const prompt = kind.aiPrompt.trim();
  return prompt || genericKindPrompt(kind);
}

/* ------------------------------------------------------------------ */
/* 内置五类                                                            */
/* ------------------------------------------------------------------ */

function preset(id: string, name: string, checklist: readonly string[]): CategoryPreset {
  return { id, name, checklist: [...checklist] };
}

function builtinKind(
  id: string,
  name: string,
  structure: KindStructure,
  presets: CategoryPreset[],
  termKinds: TermKindOption[],
): KindConfig {
  const target = BUILTIN_PROMPT_TARGETS[id];
  return {
    id,
    name,
    structure,
    builtIn: true,
    categoryPresets: presets,
    termKinds: termKinds.map((item) => ({ ...item })),
    aiPrompt: buildKindPrompt(termKinds, target.target, target.exclude),
    promptVersion: 1,
  };
}

/** 内置五类（角色 / 场景 / 物品 / 载具 / 建筑），每次返回全新对象。 */
export function createBuiltinKinds(): KindConfig[] {
  return [
    builtinKind(
      'character',
      '角色',
      'strict',
      [
        preset('outfit', '服装套', DEFAULT_OUTFIT_CHECKLIST),
        preset('action', '动作条目', DEFAULT_ACTION_CHECKLIST),
      ],
      LEGACY_TERM_KINDS,
    ),
    builtinKind(
      'scene',
      '场景',
      'loose',
      [preset('sceneMain', '场景拆解', SCENE_CHECKLIST)],
      SCENE_TERM_KINDS,
    ),
    builtinKind(
      'object',
      '物品',
      'loose',
      [preset('objectMain', '物品拆解', OBJECT_CHECKLIST)],
      OBJECT_TERM_KINDS,
    ),
    builtinKind(
      'vehicle',
      '载具',
      'loose',
      [preset('vehicleMain', '载具拆解', VEHICLE_CHECKLIST)],
      VEHICLE_TERM_KINDS,
    ),
    builtinKind(
      'architecture',
      '建筑',
      'loose',
      [preset('architectureMain', '建筑拆解', ARCHITECTURE_CHECKLIST)],
      ARCHITECTURE_TERM_KINDS,
    ),
  ];
}

export function defaultKindsConfig(): KindsConfig {
  return { version: KINDS_VERSION, kinds: createBuiltinKinds() };
}

/* ------------------------------------------------------------------ */
/* 自定义品类                                                          */
/* ------------------------------------------------------------------ */

const CUSTOM_TERM_KIND_SUFFIXES: Array<{ suffix: string; label: string }> = [
  { suffix: 'part', label: '部件' },
  { suffix: 'structure', label: '结构' },
  { suffix: 'craft', label: '材质与工艺' },
  { suffix: 'motif', label: '纹饰' },
  { suffix: 'other', label: '其他' },
];

/**
 * 生成自定义品类：loose、一个 `main` 类别（空清单）、5 个通用词条类型（按品类命名空间）。
 * 提示词留空，运行时走通用兜底；`promptVersion` 从 1 开始。
 */
export function createCustomKind(name: string, id = `kind-${createId(8)}`): KindConfig {
  const termKinds = CUSTOM_TERM_KIND_SUFFIXES.map(({ suffix, label }) => ({
    id: `${id}.${suffix}`,
    label,
  }));
  return {
    id,
    name: name.trim(),
    structure: 'loose',
    builtIn: false,
    categoryPresets: [{ id: 'main', name: `${name.trim()}拆解`, checklist: [] }],
    termKinds,
    aiPrompt: '',
    promptVersion: 1,
  };
}

/* ------------------------------------------------------------------ */
/* 纯查询助手                                                          */
/* ------------------------------------------------------------------ */

/** 品类名归一：NFKC + trim + 小写；用于同名检查。 */
export function normalizeKindName(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}

export function findKind(
  kinds: readonly KindConfig[],
  kindId: string | null | undefined,
): KindConfig | undefined {
  if (!kindId) return undefined;
  return kinds.find((kind) => kind.id === kindId);
}

export function defaultKindName(kindId: string | null | undefined): string {
  const found = createBuiltinKinds().find((kind) => kind.id === kindId);
  if (found) return found.name;
  return kindId ?? '角色';
}

export function kindNameOf(
  kinds: readonly KindConfig[],
  kindId: string | null | undefined,
  fallback = '角色',
): string {
  return findKind(kinds, kindId)?.name ?? (kindId ? defaultKindName(kindId) : fallback);
}

/** 旧 `Category.kind` 占位值：只有 character 的动作预设用 `'action'`，其余用 `'outfit'`。 */
export function legacyCategoryKind(kindId: string, presetId: string): CategoryKind {
  return kindId === 'character' && presetId === 'action' ? 'action' : 'outfit';
}

/** 类别当前指向的预设 id：新数据读 kindId，旧数据回退 kind。 */
export function categoryKindId(category: Pick<Category, 'kind' | 'kindId'>): string {
  return category.kindId ?? category.kind;
}

export function allTermKindIds(kinds: readonly KindConfig[]): Set<string> {
  const ids = new Set<string>(LEGACY_TERM_KIND_IDS);
  for (const kind of kinds) {
    for (const option of kind.termKinds) ids.add(option.id);
  }
  return ids;
}

/** 词条类型显示名：先查所有品类的 termKinds，再回退旧六值，最后「其他」。 */
export function termKindLabel(value: string, kinds: readonly KindConfig[] = []): string {
  for (const kind of kinds) {
    const found = kind.termKinds.find((option) => option.id === value);
    if (found) return found.label;
  }
  return TERM_KIND_LABELS[value] ?? '其他';
}

/** 品类可用的词条类型：自定义空提示词时给 AI 用的兜底类型。 */
export function kindTermKinds(kinds: readonly KindConfig[], kindId: string): TermKindOption[] {
  return findKind(kinds, kindId)?.termKinds ?? [];
}

export function isValidKindName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length > 0 && Array.from(trimmed).length <= MAX_KIND_NAME_LENGTH;
}

export function isValidTermKindId(id: string): boolean {
  return id.trim().length > 0 && Array.from(id).length <= MAX_TERM_KIND_ID_LENGTH;
}

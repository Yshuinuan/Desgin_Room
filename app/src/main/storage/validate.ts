/**
 * 保存前 / 加载后的结构校验（R5）：
 * - 拒绝缺 id、类型不对、categoryId / 容器 / 元素引用断裂、id 重复、类别与容器重名。
 * - 只做「明显不合法」的拦截，不替 P2 做业务判断（例如清单是否勾完）。
 */

import {
  KINDS_VERSION,
  LEGACY_TERM_KIND_IDS,
  MAX_KIND_NAME_LENGTH,
  MAX_TERM_KIND_ID_LENGTH,
} from '../../shared/constants';
import { normalizeKindName } from '../../shared/kinds';
import { isSafeFileName } from '../../shared/urls';
import type {
  AppSettings,
  ArrowElement,
  CanvasDoc,
  CanvasElement,
  Category,
  CategoryPreset,
  ChecklistItem,
  ChecklistTemplate,
  Container,
  ContainerShape,
  CharacterMeta,
  ImageElement,
  KindConfig,
  KindStructure,
  KindsConfig,
  MigrationRecord,
  Point,
  Term,
  TermCardElement,
  TermKindOption,
  TermReferenceImage,
  TextColor,
  TextElement,
  TextSize,
} from '../../shared/types';
import { QwsError } from './errors';

const BUILTIN_KIND_IDS = ['character', 'scene', 'object', 'vehicle', 'architecture'] as const;
const LEGACY_TERM_SET = new Set<string>(LEGACY_TERM_KIND_IDS);
const BUILTIN_PRESET_IDS: Record<string, string[]> = {
  character: ['outfit', 'action'],
  scene: ['sceneMain'],
  object: ['objectMain'],
  vehicle: ['vehicleMain'],
  architecture: ['architectureMain'],
};
const TEXT_SIZES: TextSize[] = ['body', 'emphasis', 'annotation'];
const TEXT_COLORS: TextColor[] = ['default', 'accent', 'muted'];
const ELEMENT_TYPES = ['image', 'text', 'arrow', 'termCard'] as const;

function fail(fieldPath: string, message: string): never {
  throw new QwsError('VALIDATION_ERROR', `数据校验失败：${fieldPath} ${message}`, {
    path: fieldPath,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordOf(value: unknown, fieldPath: string): Record<string, unknown> {
  if (!isRecord(value)) fail(fieldPath, '应为对象');
  return value;
}

function stringOf(
  value: unknown,
  fieldPath: string,
  options: { allowEmpty?: boolean; maxLength?: number } = {},
): string {
  if (typeof value !== 'string') fail(fieldPath, '应为字符串');
  if (!options.allowEmpty && value.trim().length === 0) fail(fieldPath, '不能为空');
  if (options.maxLength !== undefined && value.length > options.maxLength) {
    fail(fieldPath, `长度超过 ${options.maxLength}`);
  }
  return value;
}

function nullableStringOf(value: unknown, fieldPath: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') fail(fieldPath, '应为字符串或 null');
  return value;
}

function stringArrayOf(value: unknown, fieldPath: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(fieldPath, '应为字符串数组');
  return value.map((item, index) => stringOf(item, `${fieldPath}[${index}]`, { allowEmpty: true }));
}

function numberOf(
  value: unknown,
  fieldPath: string,
  options: { min?: number; max?: number; integer?: boolean } = {},
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(fieldPath, '应为有限数字');
  if (options.max !== undefined && value > options.max) fail(fieldPath, `不能大于 ${options.max}`);
  if (options.integer && !Number.isInteger(value)) fail(fieldPath, '应为整数');
  if (options.min !== undefined && value < options.min) fail(fieldPath, `不能小于 ${options.min}`);
  return value;
}

function booleanOf(value: unknown, fieldPath: string): boolean {
  if (typeof value !== 'boolean') fail(fieldPath, '应为布尔值');
  return value;
}

function arrayOf(value: unknown, fieldPath: string): unknown[] {
  if (!Array.isArray(value)) fail(fieldPath, '应为数组');
  return value;
}

function isoDateOf(value: unknown, fieldPath: string): string {
  const text = stringOf(value, fieldPath, { maxLength: 64 });
  if (Number.isNaN(Date.parse(text))) fail(fieldPath, '应为可解析的时间字符串');
  return text;
}

function pointOf(value: unknown, fieldPath: string): Point {
  const record = recordOf(value, fieldPath);
  return {
    x: numberOf(record.x, `${fieldPath}.x`),
    y: numberOf(record.y, `${fieldPath}.y`),
  };
}

function assertUniqueIds(items: { id: string }[], fieldPath: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) fail(fieldPath, `存在重复 id：${item.id}`);
    seen.add(item.id);
  }
}

/* ------------------------------------------------------------------ */
/* 角色元信息                                                          */
/* ------------------------------------------------------------------ */

export function validateCharacterMeta(raw: unknown, expectedId?: string): CharacterMeta {
  const record = recordOf(raw, '收藏品.json');
  const id = stringOf(record.id, '收藏品.json.id', { maxLength: 128 });
  if (expectedId && id !== expectedId) fail('收藏品.json.id', `与请求的收藏品 id 不一致（${expectedId}）`);
  const meta: CharacterMeta = {
    id,
    // v3：旧数据缺 kindId 一律视为角色（06 §8.3）；新数据必写。
    kindId: stringOf(record.kindId ?? 'character', '收藏品.json.kindId', { maxLength: 128 }),
    name: stringOf(record.name, '收藏品.json.name', { maxLength: 200 }).trim(),
    aliases: stringArrayOf(record.aliases, '收藏品.json.aliases'),
    source: stringOf(record.source ?? '', '收藏品.json.source', { allowEmpty: true }),
    tags: stringArrayOf(record.tags, '收藏品.json.tags'),
    summary: stringOf(record.summary ?? '', '收藏品.json.summary', { allowEmpty: true }),
    coverElementId: nullableStringOf(record.coverElementId, '收藏品.json.coverElementId'),
    note: stringOf(record.note ?? '', '收藏品.json.note', { allowEmpty: true }),
    createdAt: isoDateOf(record.createdAt, '收藏品.json.createdAt'),
    updatedAt: isoDateOf(record.updatedAt, '收藏品.json.updatedAt'),
  };
  if (meta.name.length === 0) fail('收藏品.json.name', '不能为空');
  return meta;
}

/* ------------------------------------------------------------------ */
/* 画布                                                                */
/* ------------------------------------------------------------------ */

function parseChecklistItem(raw: unknown, fieldPath: string): ChecklistItem {
  const record = recordOf(raw, fieldPath);
  return {
    id: stringOf(record.id, `${fieldPath}.id`, { maxLength: 128 }),
    name: stringOf(record.name, `${fieldPath}.name`, { allowEmpty: true }),
    checked: booleanOf(record.checked, `${fieldPath}.checked`),
    note: stringOf(record.note ?? '', `${fieldPath}.note`, { allowEmpty: true }),
    order: numberOf(record.order, `${fieldPath}.order`, { min: 0 }),
  };
}

function parseCategory(raw: unknown, fieldPath: string, kind?: KindConfig): Category {
  const record = recordOf(raw, fieldPath);
  const kindValue = record.kind;
  if (kindValue !== 'outfit' && kindValue !== 'action') {
    fail(`${fieldPath}.kind`, '只能是 outfit 或 action（v3 起仅作兼容占位，权威字段是 kindId）');
  }
  const kindId =
    record.kindId === undefined
      ? kindValue
      : stringOf(record.kindId, `${fieldPath}.kindId`, { maxLength: 128 });
  if (kind && !kind.categoryPresets.some((presetItem) => presetItem.id === kindId)) {
    fail(
      `${fieldPath}.kindId`,
      `不属于品类「${kind.name}」的预设类别：${kindId}（可用：${kind.categoryPresets
        .map((presetItem) => presetItem.id)
        .join(' / ')}）`,
    );
  }
  const checklist = arrayOf(record.checklist, `${fieldPath}.checklist`).map((item, index) =>
    parseChecklistItem(item, `${fieldPath}.checklist[${index}]`),
  );
  assertUniqueIds(checklist, `${fieldPath}.checklist`);
  const category: Category = {
    id: stringOf(record.id, `${fieldPath}.id`, { maxLength: 128 }),
    kind: kindValue,
    kindId,
    name: stringOf(record.name, `${fieldPath}.name`, { maxLength: 200 }).trim(),
    typeLabel: nullableStringOf(record.typeLabel, `${fieldPath}.typeLabel`),
    aliases: stringArrayOf(record.aliases, `${fieldPath}.aliases`),
    sourceNote: stringOf(record.sourceNote ?? '', `${fieldPath}.sourceNote`, { allowEmpty: true }),
    note: stringOf(record.note ?? '', `${fieldPath}.note`, { allowEmpty: true }),
    order: numberOf(record.order, `${fieldPath}.order`, { min: 0 }),
    disabled: booleanOf(record.disabled ?? false, `${fieldPath}.disabled`),
    checklist,
  };
  if (category.name.length === 0) fail(`${fieldPath}.name`, '不能为空');
  return category;
}

function parseShape(raw: unknown, fieldPath: string): ContainerShape {
  const record = recordOf(raw, fieldPath);
  if (record.kind === 'rect') {
    return {
      kind: 'rect',
      x: numberOf(record.x, `${fieldPath}.x`),
      y: numberOf(record.y, `${fieldPath}.y`),
      width: numberOf(record.width, `${fieldPath}.width`, { min: 0 }),
      height: numberOf(record.height, `${fieldPath}.height`, { min: 0 }),
    };
  }
  if (record.kind === 'polygon') {
    const points = arrayOf(record.points, `${fieldPath}.points`).map((point, index) =>
      pointOf(point, `${fieldPath}.points[${index}]`),
    );
    if (points.length < 3) fail(`${fieldPath}.points`, '多边形至少需要 3 个点');
    return { kind: 'polygon', points };
  }
  return fail(`${fieldPath}.kind`, '只能是 rect 或 polygon');
}

function parseContainer(raw: unknown, fieldPath: string): Container {
  const record = recordOf(raw, fieldPath);
  const elementIds = stringArrayOf(record.elementIds, `${fieldPath}.elementIds`);
  if (new Set(elementIds).size !== elementIds.length) {
    fail(`${fieldPath}.elementIds`, '同一元素不能重复关联');
  }
  return {
    id: stringOf(record.id, `${fieldPath}.id`, { maxLength: 128 }),
    title: stringOf(record.title, `${fieldPath}.title`, { maxLength: 200 }).trim(),
    categoryId: nullableStringOf(record.categoryId, `${fieldPath}.categoryId`),
    parentId: nullableStringOf(record.parentId, `${fieldPath}.parentId`),
    note: stringOf(record.note ?? '', `${fieldPath}.note`, { allowEmpty: true }),
    colorIndex: numberOf(record.colorIndex, `${fieldPath}.colorIndex`, { min: 0, integer: true }),
    order: numberOf(record.order, `${fieldPath}.order`, { min: 0 }),
    shape: parseShape(record.shape, `${fieldPath}.shape`),
    elementIds,
  };
}

function assertColorIndex(value: number, fieldPath: string): number {
  if (value > 7) fail(fieldPath, '颜色编号范围是 0–7');
  return value;
}

function parseImageElement(
  record: Record<string, unknown>,
  base: Omit<ImageElement, 'type' | 'fileName' | 'originalName' | 'pixelWidth' | 'pixelHeight' | 'byteSize'>,
  fieldPath: string,
): ImageElement {
  return {
    ...base,
    type: 'image',
    fileName: stringOf(record.fileName, `${fieldPath}.fileName`, { maxLength: 255 }),
    originalName: stringOf(record.originalName ?? '', `${fieldPath}.originalName`, {
      allowEmpty: true,
    }),
    pixelWidth: numberOf(record.pixelWidth, `${fieldPath}.pixelWidth`, { min: 0 }),
    pixelHeight: numberOf(record.pixelHeight, `${fieldPath}.pixelHeight`, { min: 0 }),
    byteSize: numberOf(record.byteSize, `${fieldPath}.byteSize`, { min: 0 }),
  };
}

function parseTextElement(
  record: Record<string, unknown>,
  base: Omit<TextElement, 'type' | 'text' | 'size' | 'bold' | 'color'>,
  fieldPath: string,
): TextElement {
  const size = record.size;
  if (!TEXT_SIZES.includes(size as TextSize)) fail(`${fieldPath}.size`, '字号档不合法');
  const color = record.color;
  if (!TEXT_COLORS.includes(color as TextColor)) fail(`${fieldPath}.color`, '颜色档不合法');
  return {
    ...base,
    type: 'text',
    text: stringOf(record.text ?? '', `${fieldPath}.text`, { allowEmpty: true }),
    size: size as TextSize,
    bold: booleanOf(record.bold ?? false, `${fieldPath}.bold`),
    color: color as TextColor,
  };
}

function parseArrowElement(
  record: Record<string, unknown>,
  base: Omit<ArrowElement, 'type' | 'start' | 'end' | 'label' | 'startElementId' | 'endElementId'>,
  fieldPath: string,
): ArrowElement {
  // P1b：颜色 / 粗细是后加字段。旧数据缺省按默认值，非法值 clamp 或回退，不整份拒绝。
  const rawStrokeWidth = record.strokeWidth;
  const strokeWidth =
    typeof rawStrokeWidth === 'number' && Number.isFinite(rawStrokeWidth)
      ? Math.min(6, Math.max(1, rawStrokeWidth))
      : 2.5;
  const rawColorIndex = record.colorIndex;
  const colorIndex =
    typeof rawColorIndex === 'number' && Number.isFinite(rawColorIndex)
      ? Math.min(7, Math.max(0, Math.round(rawColorIndex)))
      : 4;
  return {
    ...base,
    type: 'arrow',
    start: pointOf(record.start, `${fieldPath}.start`),
    end: pointOf(record.end, `${fieldPath}.end`),
    label: stringOf(record.label ?? '', `${fieldPath}.label`, { allowEmpty: true }),
    startElementId: nullableStringOf(record.startElementId, `${fieldPath}.startElementId`),
    endElementId: nullableStringOf(record.endElementId, `${fieldPath}.endElementId`),
    strokeWidth,
    colorIndex,
  };
}

function parseTermCardElement(
  record: Record<string, unknown>,
  base: Omit<TermCardElement, 'type' | 'termId'>,
  fieldPath: string,
): TermCardElement {
  return {
    ...base,
    type: 'termCard',
    termId: stringOf(record.termId, `${fieldPath}.termId`, { maxLength: 128 }),
  };
}

function parseElement(raw: unknown, fieldPath: string): CanvasElement {
  const record = recordOf(raw, fieldPath);
  const type = record.type;
  if (!ELEMENT_TYPES.includes(type as (typeof ELEMENT_TYPES)[number])) {
    fail(`${fieldPath}.type`, '元素类型只能是 image / text / arrow / termCard');
  }
  const origin = record.aiOrigin === undefined ? undefined : recordOf(record.aiOrigin, fieldPath);
  const base = {
    ...(origin && {
      aiOrigin: {
        model: stringOf(origin.model, fieldPath + '.aiOrigin.model'),
        at: isoDateOf(origin.at, fieldPath + '.aiOrigin.at'),
        confidence: numberOf(origin.confidence, fieldPath + '.aiOrigin.confidence', { min: 0, max: 1 }),
      },
    }),
    id: stringOf(record.id, `${fieldPath}.id`, { maxLength: 128 }),
    x: numberOf(record.x, `${fieldPath}.x`),
    y: numberOf(record.y, `${fieldPath}.y`),
    width: numberOf(record.width, `${fieldPath}.width`, { min: 0 }),
    height: numberOf(record.height, `${fieldPath}.height`, { min: 0 }),
    z: numberOf(record.z, `${fieldPath}.z`),
  };
  switch (type) {
    case 'image':
      return parseImageElement(record, base, fieldPath);
    case 'text':
      return parseTextElement(record, base, fieldPath);
    case 'arrow':
      return parseArrowElement(record, base, fieldPath);
    case 'termCard':
      return parseTermCardElement(record, base, fieldPath);
    default:
      return fail(`${fieldPath}.type`, '元素类型不合法');
  }
}

export interface CanvasValidationOptions {
  /** 收藏品所属品类配置；传了就校验 Category.kindId 属于该品类的预设。 */
  kind?: KindConfig;
}

/** 校验并归一化 `画布.json`；不合法直接抛 VALIDATION_ERROR。 */
export function validateCanvasDoc(
  raw: unknown,
  expectedCharacterId: string,
  options: CanvasValidationOptions = {},
): CanvasDoc {
  const record = recordOf(raw, '画布.json');
  const characterId = stringOf(record.characterId, '画布.json.characterId', { maxLength: 128 });
  if (characterId !== expectedCharacterId) {
    fail('画布.json.characterId', `与收藏品 id 不一致（${expectedCharacterId}）`);
  }

  const categories = arrayOf(record.categories, '画布.json.categories').map((item, index) =>
    parseCategory(item, `categories[${index}]`, options.kind),
  );
  const containers = arrayOf(record.containers, '画布.json.containers').map((item, index) =>
    parseContainer(item, `containers[${index}]`),
  );
  const elements = arrayOf(record.elements, '画布.json.elements').map((item, index) =>
    parseElement(item, `elements[${index}]`),
  );

  assertUniqueIds(categories, 'categories');
  assertUniqueIds(containers, 'containers');
  assertUniqueIds(elements, 'elements');

  const categoryIds = new Set(categories.map((category) => category.id));
  const elementIds = new Set(elements.map((element) => element.id));

  // 类别重名：同一收藏品下不允许（01 §4.5）
  const categoryNames = new Set<string>();
  for (const category of categories) {
    const key = category.name.normalize('NFKC').trim().toLowerCase();
    if (categoryNames.has(key)) fail('categories', `类别重名：${category.name}`);
    categoryNames.add(key);
  }

  // 容器：类别引用、元素引用、同一类别内所有容器（含子容器）标题唯一（07 §5.4）
  const containerNamesByCategory = new Map<string, Set<string>>();
  for (const [index, container] of containers.entries()) {
    if (container.categoryId !== null && !categoryIds.has(container.categoryId)) {
      fail(`containers[${index}].categoryId`, `引用的类别不存在：${container.categoryId}`);
    }
    for (const [elementIndex, elementId] of container.elementIds.entries()) {
      if (!elementIds.has(elementId)) {
        fail(`containers[${index}].elementIds[${elementIndex}]`, `引用的元素不存在：${elementId}`);
      }
    }
    const colorIndex = container.colorIndex;
    assertColorIndex(colorIndex, `containers[${index}].colorIndex`);
    const scopeKey = container.categoryId ?? '__none__';
    const names = containerNamesByCategory.get(scopeKey) ?? new Set<string>();
    const titleKey = container.title.normalize('NFKC').trim().toLowerCase();
    if (names.has(titleKey)) fail(`containers[${index}].title`, `同一类别下容器重名：${container.title}`);
    names.add(titleKey);
    containerNamesByCategory.set(scopeKey, names);
  }

  // 容器最多两层（07 §3）：parentId 必须指向同类别的顶层容器，不能自指/跨类别。
  const containerById = new Map(containers.map((container) => [container.id, container]));
  for (const [index, container] of containers.entries()) {
    const parentId = container.parentId ?? null;
    if (parentId === null) continue;
    const parent = containerById.get(parentId);
    if (!parent) {
      fail(`containers[${index}].parentId`, `父容器不存在：${parentId}`);
    }
    if (parent.id === container.id) {
      fail(`containers[${index}].parentId`, '容器不能以自己为父容器');
    }
    if ((parent.parentId ?? null) !== null) {
      fail(`containers[${index}].parentId`, '最多两层：父容器本身不能再有父容器');
    }
    if (parent.categoryId !== container.categoryId) {
      fail(`containers[${index}].parentId`, '子容器必须与父容器同类别');
    }
  }

  // 箭头绑定不能悬空
  for (const [index, element] of elements.entries()) {
    if (element.type !== 'arrow') continue;
    if (element.startElementId !== null && !elementIds.has(element.startElementId)) {
      fail(`elements[${index}].startElementId`, `绑定的元素不存在：${element.startElementId}`);
    }
    if (element.endElementId !== null && !elementIds.has(element.endElementId)) {
      fail(`elements[${index}].endElementId`, `绑定的元素不存在：${element.endElementId}`);
    }
    if (element.startElementId === element.id || element.endElementId === element.id) {
      fail(`elements[${index}]`, '箭头不能绑定自身');
    }
  }

  return { characterId, categories, containers, elements };
}

/* ------------------------------------------------------------------ */
/* 词条                                                                */
/* ------------------------------------------------------------------ */

function parseReferenceImage(raw: unknown, fieldPath: string): TermReferenceImage {
  const record = recordOf(raw, fieldPath);
  const fileName = stringOf(record.fileName, `${fieldPath}.fileName`, { maxLength: 255 });
  if (!isSafeFileName(fileName)) fail(`${fieldPath}.fileName`, '文件名不安全');
  const image: TermReferenceImage = {
    fileName,
    originalName: stringOf(record.originalName ?? '', `${fieldPath}.originalName`, {
      allowEmpty: true,
    }),
  };
  // 08 §3.3：addedAt 可选；有值必须是合法 ISO，缺失不报错、不补默认值。
  if (record.addedAt !== undefined) {
    image.addedAt = isoDateOf(record.addedAt, `${fieldPath}.addedAt`);
  }
  return image;
}

export function validateTerm(raw: unknown, expectedId?: string): Term {
  const record = recordOf(raw, '词条');
  const id = stringOf(record.id, '词条.id', { maxLength: 128 });
  if (expectedId && id !== expectedId) fail('词条.id', `与请求的词条 id 不一致（${expectedId}）`);
  // v3：kind 放宽为字符串（旧六值 + 各品类 termKinds）。存储层不丢未知值，显示回退由 UI 做。
  const kind = stringOf(record.kind, '词条.kind', { maxLength: MAX_TERM_KIND_ID_LENGTH });
  const images = arrayOf(record.images ?? [], '词条.images').map((item, index) =>
    parseReferenceImage(item, `词条.images[${index}]`),
  );
  return {
    id,
    name: stringOf(record.name, '词条.name', { maxLength: 200 }).trim(),
    aliases: stringArrayOf(record.aliases, '词条.aliases'),
    kind,
    summary: stringOf(record.summary ?? '', '词条.summary', { allowEmpty: true }),
    points: stringArrayOf(record.points, '词条.points'),
    images,
    createdAt: isoDateOf(record.createdAt, '词条.createdAt'),
    updatedAt: isoDateOf(record.updatedAt, '词条.updatedAt'),
  };
}

/* ------------------------------------------------------------------ */
/* 模板 / 设置                                                         */
/* ------------------------------------------------------------------ */

export function validateTemplate(raw: unknown, expectedKind?: 'outfit' | 'action'): ChecklistTemplate {
  const record = recordOf(raw, '模板');
  const kind = record.kind;
  if (kind !== 'outfit' && kind !== 'action') fail('模板.kind', '只能是 outfit 或 action');
  if (expectedKind && kind !== expectedKind) fail('模板.kind', `与文件名对应类型不一致（${expectedKind}）`);
  const items = arrayOf(record.items, '模板.items').map((item, index) => {
    const itemRecord = recordOf(item, `模板.items[${index}]`);
    return {
      name: stringOf(itemRecord.name, `模板.items[${index}].name`, { maxLength: 100 }).trim(),
      order: numberOf(itemRecord.order, `模板.items[${index}].order`, { min: 0 }),
    };
  });
  if (items.some((item) => item.name.length === 0)) fail('模板.items', '条目名称不能为空');
  return { kind, items };
}

export function validateSettings(raw: unknown): Omit<AppSettings, 'ai'> {
  const record = recordOf(raw, '设置.json');
  const dataVersion = numberOf(record.dataVersion, '设置.json.dataVersion', { min: 1, integer: true });
  const schemaVersion = numberOf(record.schemaVersion, '设置.json.schemaVersion', {
    min: 1,
    integer: true,
  });
  const base: Omit<AppSettings, 'ai'> = {
    dataVersion,
    schemaVersion,
    createdAt: isoDateOf(record.createdAt, '设置.json.createdAt'),
  };
  if (record.kindsVersion !== undefined) {
    base.kindsVersion = numberOf(record.kindsVersion, '设置.json.kindsVersion', {
      min: 1,
      integer: true,
    });
  }
  if (record.migration !== undefined) base.migration = parseMigrationRecord(record.migration);
  return base;
}

function parseMigrationRecord(raw: unknown): MigrationRecord {
  const record = recordOf(raw, '设置.json.migration');
  return {
    at: isoDateOf(record.at, '设置.json.migration.at'),
    fromSchema: numberOf(record.fromSchema, '设置.json.migration.fromSchema', { min: 1, integer: true }),
    backupDir: stringOf(record.backupDir, '设置.json.migration.backupDir', { maxLength: 200 }),
    copiedCount: numberOf(record.copiedCount, '设置.json.migration.copiedCount', {
      min: 0,
      integer: true,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* 品类配置（06 §5.5）                                                 */
/* ------------------------------------------------------------------ */

function parseKindStructure(value: unknown, fieldPath: string): KindStructure {
  if (value !== 'strict' && value !== 'loose') fail(fieldPath, '只能是 strict 或 loose');
  return value;
}

function parseCategoryPreset(raw: unknown, fieldPath: string): CategoryPreset {
  const record = recordOf(raw, fieldPath);
  const checklist = arrayOf(record.checklist, `${fieldPath}.checklist`).map((item, index) =>
    stringOf(item, `${fieldPath}.checklist[${index}]`, { maxLength: 100 }).trim(),
  );
  if (checklist.some((name) => name.length === 0)) {
    fail(`${fieldPath}.checklist`, '清单条目名不能为空');
  }
  return {
    id: stringOf(record.id, `${fieldPath}.id`, { maxLength: 128 }),
    name: stringOf(record.name, `${fieldPath}.name`, { maxLength: 100 }).trim(),
    checklist,
  };
}

function parseTermKindOption(raw: unknown, fieldPath: string): TermKindOption {
  const record = recordOf(raw, fieldPath);
  return {
    id: stringOf(record.id, `${fieldPath}.id`, { maxLength: MAX_TERM_KIND_ID_LENGTH }),
    label: stringOf(record.label, `${fieldPath}.label`, { maxLength: 60 }).trim(),
  };
}

function parseKindConfig(raw: unknown, fieldPath: string): KindConfig {
  const record = recordOf(raw, fieldPath);
  const id = stringOf(record.id, `${fieldPath}.id`, { maxLength: 128 });
  const categoryPresets = arrayOf(record.categoryPresets, `${fieldPath}.categoryPresets`).map(
    (item, index) => parseCategoryPreset(item, `${fieldPath}.categoryPresets[${index}]`),
  );
  if (categoryPresets.length === 0) fail(`${fieldPath}.categoryPresets`, '至少需要 1 个预设类别');
  assertUniqueIds(categoryPresets, `${fieldPath}.categoryPresets`);
  const presetNames = new Set<string>();
  for (const presetItem of categoryPresets) {
    const name = normalizeKindName(presetItem.name);
    if (presetNames.has(name)) fail(`${fieldPath}.categoryPresets`, `预设类别重名：${presetItem.name}`);
    presetNames.add(name);
  }
  const termKinds = arrayOf(record.termKinds, `${fieldPath}.termKinds`).map((item, index) =>
    parseTermKindOption(item, `${fieldPath}.termKinds[${index}]`),
  );
  if (termKinds.length === 0) fail(`${fieldPath}.termKinds`, '至少需要 1 个词条类型');
  assertUniqueIds(termKinds, `${fieldPath}.termKinds`);
  const builtIn = booleanOf(record.builtIn ?? false, `${fieldPath}.builtIn`);
  if (builtIn && !BUILTIN_KIND_IDS.includes(id as (typeof BUILTIN_KIND_IDS)[number])) {
    fail(`${fieldPath}.builtIn`, `未知内置品类：${id}`);
  }
  return {
    id,
    name: stringOf(record.name, `${fieldPath}.name`, { maxLength: MAX_KIND_NAME_LENGTH }).trim(),
    structure: parseKindStructure(record.structure, `${fieldPath}.structure`),
    builtIn,
    categoryPresets,
    termKinds,
    aiPrompt: stringOf(record.aiPrompt ?? '', `${fieldPath}.aiPrompt`, { allowEmpty: true }),
    promptVersion: numberOf(record.promptVersion, `${fieldPath}.promptVersion`, {
      min: 1,
      integer: true,
    }),
  };
}

/** 校验 `品类.json`；内置五类必须齐全且 builtIn=true。 */
export function validateKindsConfig(raw: unknown): KindsConfig {
  const record = recordOf(raw, '品类.json');
  const version = numberOf(record.version, '品类.json.version', { min: 1, integer: true });
  if (version !== KINDS_VERSION) {
    fail('品类.json.version', `版本 ${version} 不受支持（当前 ${KINDS_VERSION}）`);
  }
  const kinds = arrayOf(record.kinds, '品类.json.kinds').map((item, index) =>
    parseKindConfig(item, `kinds[${index}]`),
  );
  if (kinds.length === 0) fail('品类.json.kinds', '至少需要 1 个品类');
  assertUniqueIds(kinds, '品类.json.kinds');
  const names = new Set<string>();
  for (const kind of kinds) {
    const name = normalizeKindName(kind.name);
    if (names.has(name)) fail('品类.json.kinds', `品类同名：${kind.name}`);
    names.add(name);
  }
  for (const builtinId of BUILTIN_KIND_IDS) {
    const found = kinds.find((kind) => kind.id === builtinId);
    if (!found) fail('品类.json.kinds', `缺少内置品类：${builtinId}`);
    if (!found.builtIn) fail('品类.json.kinds', `内置品类必须 builtIn=true：${builtinId}`);
    const expectedStructure = builtinId === 'character' ? 'strict' : 'loose';
    if (found.structure !== expectedStructure) {
      fail('品类.json.kinds', `内置品类 ${builtinId} 的 structure 必须是 ${expectedStructure}`);
    }
    for (const presetId of BUILTIN_PRESET_IDS[builtinId]) {
      if (!found.categoryPresets.some((preset) => preset.id === presetId)) {
        fail('品类.json.kinds', `内置品类 ${builtinId} 缺少预设类别：${presetId}`);
      }
    }
  }
  const termKindIds = new Set<string>();
  for (const kind of kinds) {
    for (const option of kind.termKinds) {
      if (kind.id !== 'character' && LEGACY_TERM_SET.has(option.id)) {
        fail('品类.json.kinds', `旧词条类型 id 只能用于角色品类：${option.id}`);
      }
      if (termKindIds.has(option.id)) {
        fail('品类.json.kinds', `词条类型 id 重复：${option.id}（必须全局唯一）`);
      }
      termKindIds.add(option.id);
    }
  }
  return { version, kinds };
}

/**
 * 种子数据（R17）：1 个示例角色（2 套服装 + 1 个动作、3 个容器、图片/文本/箭头/词条卡各≥1）、
 * 6 个词条、两套模板。默认不覆盖已有数据；`--force` 只清固定 seed id 的示例角色与种子词条。
 */

import { normalizeTermName, summarizeCharacter } from '../../shared/domain';
import { checklistFromTemplate, defaultTemplate } from '../../shared/templates';
import type {
  CanvasDoc,
  CanvasElement,
  Category,
  CategoryKind,
  CharacterSummary,
  ChecklistItem,
  Container,
  TermKind,
} from '../../shared/types';
import { ensureDataRoot } from '../storage/dataRoot';
import { QwsError } from '../storage/errors';
import { QwsService } from '../storage/service';
import { createSeedImageA, createSeedImageB, seedImagePixelSize } from './png';

export const SEED_CHARACTER_ID = 'demochar0001';

export const SEED_TERM_IDS = [
  'sterm001',
  'sterm002',
  'sterm003',
  'sterm004',
  'sterm005',
  'sterm006',
] as const;

interface SeedTermDefinition {
  id: string;
  name: string;
  aliases: string[];
  kind: TermKind;
  summary: string;
  points: string[];
}

const SEED_TERMS: SeedTermDefinition[] = [
  {
    id: 'sterm001',
    name: '袴',
    aliases: ['hakama'],
    kind: 'garmentPart',
    summary: '和服下身的褶裙，裤脚宽大，行动时摆动明显。',
    points: ['裤脚通常到脚踝，侧面可能开衩', '褶量决定走路的摆幅'],
  },
  {
    id: 'sterm002',
    name: '襷',
    aliases: ['tasuki'],
    kind: 'garmentPart',
    summary: '',
    points: [],
  },
  {
    id: 'sterm003',
    name: '立领',
    aliases: ['stand collar'],
    kind: 'garmentPart',
    summary: '贴着脖子立起的一圈领子，常见于制服与和服内衬。',
    points: ['领高决定气质，2–4cm 最常用', '后颈处要留出活动量'],
  },
  {
    id: 'sterm004',
    name: '巫女服',
    aliases: ['miko outfit'],
    kind: 'outfitSet',
    summary: '白衣绯袴的组合，用红色襷把袖子固定在肩上。',
    points: ['白衣的袖口宽大', '襷从背后绕到肩前打结'],
  },
  {
    id: 'sterm005',
    name: '持刀突刺',
    aliases: ['thrust'],
    kind: 'action',
    summary: '重心前压、前手引导刀尖向前的直线攻击。',
    points: ['肩胯同向，后脚蹬地', '刀尖与视线同高'],
  },
  {
    id: 'sterm006',
    name: '毛呢',
    aliases: ['wool'],
    kind: 'material',
    summary: '',
    points: [],
  },
];

export interface SeedOptions {
  dataRoot: string;
  force?: boolean;
  log?: (message: string) => void;
}

export interface SeedResult {
  skipped: boolean;
  dataRoot: string;
  characterId: string | null;
  termIds: string[];
  summary: CharacterSummary | null;
}

function buildChecklist(
  kind: CategoryKind,
  checkedCount: number,
  noteAt?: { index: number; note: string },
): ChecklistItem[] {
  return checklistFromTemplate(defaultTemplate(kind)).map((item, index) => ({
    ...item,
    checked: index < checkedCount,
    note: noteAt && noteAt.index === index ? noteAt.note : '',
  }));
}

function rectContainer(
  id: string,
  title: string,
  categoryId: string,
  order: number,
  colorIndex: number,
  rect: { x: number; y: number; width: number; height: number },
  elementIds: string[],
  note = '',
): Container {
  return {
    id,
    title,
    categoryId,
    parentId: null,
    note,
    colorIndex,
    order,
    shape: { kind: 'rect', ...rect },
    elementIds,
  };
}

export async function runSeed(options: SeedOptions): Promise<SeedResult> {
  const log = options.log ?? (() => undefined);
  const ensured = await ensureDataRoot(options.dataRoot);
  if (!ensured.writable) {
    throw new Error(ensured.error ?? `数据目录不可写：${options.dataRoot}`);
  }

  const service = new QwsService(options.dataRoot);
  service.writable = true;
  const existing = await service.characters.list();
  if (existing.length > 0 && !options.force) {
    log(`[seed] 数据目录已有 ${existing.length} 个角色，跳过种子写入。加 --force 可重建示例数据。`);
    return {
      skipped: true,
      dataRoot: service.root,
      characterId: null,
      termIds: [],
      summary: null,
    };
  }

  if (options.force) {
    try {
      await service.characters.remove(SEED_CHARACTER_ID);
    } catch (error) {
      if (!(error instanceof QwsError && error.code === 'NOT_FOUND')) throw error;
    }
    for (const termId of SEED_TERM_IDS) {
      try {
        const references = await service.terms.references(termId);
        if (references.count > 0) {
          log(
            `[seed] 种子词条 ${termId} 仍被用户角色引用（${references.count} 处），保留原文件不清理。`,
          );
          continue;
        }
      } catch (error) {
        if (error instanceof QwsError && error.code === 'NOT_FOUND') {
          continue;
        }
        log(`[seed] 无法确认种子词条 ${termId} 的引用，保留不清理。`);
        continue;
      }
      await service.terms.removeSeedTerm(termId);
    }
    log('[seed] --force：已清理旧的示例角色；（未被用户引用的）种子词条会重建，用户数据未动。');
  }

  const now = new Date();
  const termIdBySeedId = new Map<string, string>();
  const existingTerms = await service.terms.list();
  for (const definition of SEED_TERMS) {
    const match = existingTerms.find(
      (term) =>
        term.id === definition.id ||
        normalizeTermName(term.name) === normalizeTermName(definition.name),
    );
    if (match) {
      termIdBySeedId.set(definition.id, match.id);
      log(`[seed] 复用已有词条：${match.name}`);
      continue;
    }
    const { term } = await service.terms.save(
      {
        name: definition.name,
        aliases: definition.aliases,
        kind: definition.kind,
        summary: definition.summary,
        points: definition.points,
      },
      { id: definition.id, createdAt: now },
    );
    termIdBySeedId.set(definition.id, term.id);
    log(`[seed] 写入词条：${term.name}`);
  }

  const bundle = await service.characters.create(
    {
      name: '示例角色·巫女',
      kindId: 'character',
      source: '雾岛物语',
      aliases: ['巫女', '神社的巫女'],
      tags: ['神社', '战斗'],
      summary: '神社的巫女，擅长居合；用来演示奇物收藏室的完整流程。',
      note: '这是种子数据，可以整体删除；词条与模板会保留。',
    },
    { id: SEED_CHARACTER_ID, createdAt: now },
  );
  const characterId = bundle.meta.id;

  const imageA = await service.images.importBytes(
    { kind: 'character', characterId },
    {
      originalName: '设定图-正面.png',
      bytes: createSeedImageA(),
      pixelWidth: seedImagePixelSize.a.width,
      pixelHeight: seedImagePixelSize.a.height,
    },
  );
  const imageB = await service.images.importBytes(
    { kind: 'character', characterId },
    {
      originalName: '设定图-背面.png',
      bytes: createSeedImageB(),
      pixelWidth: seedImagePixelSize.b.width,
      pixelHeight: seedImagePixelSize.b.height,
    },
  );

  const termHakama = termIdBySeedId.get('sterm001') as string;
  const termTasuki = termIdBySeedId.get('sterm002') as string;

  const categories: Category[] = [
    {
      id: 'seedcat001',
      kind: 'outfit',
      kindId: 'outfit',
      name: '巫女服',
      typeLabel: '古装',
      aliases: ['袴装'],
      sourceNote: '第 3 话 · 神社参拜',
      note: '主参考来自正面立绘。',
      order: 1,
      disabled: false,
      checklist: buildChecklist('outfit', 7, { index: 2, note: '袖口还没量' }),
    },
    {
      id: 'seedcat002',
      kind: 'outfit',
      kindId: 'outfit',
      name: '战斗服',
      typeLabel: '战斗',
      aliases: [],
      sourceNote: '第 7 话 · 夜间战斗',
      note: '',
      order: 2,
      disabled: false,
      checklist: buildChecklist('outfit', 2),
    },
    {
      id: 'seedcat003',
      kind: 'action',
      kindId: 'action',
      name: '拔刀',
      typeLabel: '战斗',
      aliases: ['居合'],
      sourceNote: '第 7 话 · 居合',
      note: '动作拆解示例。',
      order: 3,
      disabled: false,
      checklist: buildChecklist('action', 3),
    },
  ];

  const containers: Container[] = [
    rectContainer(
      'seedcon001',
      '上衣层',
      'seedcat001',
      1,
      0,
      { x: 60, y: 60, width: 680, height: 560 },
      ['seedel0001', 'seedel0002', 'seedel0004', 'seedel0005'],
      '从正面上半身截取。',
    ),
    {
      id: 'seedcon002',
      title: '腰部',
      categoryId: 'seedcat001',
      parentId: null,
      note: '',
      colorIndex: 1,
      order: 2,
      shape: {
        kind: 'polygon',
        points: [
          { x: 60, y: 90 },
          { x: 720, y: 90 },
          { x: 720, y: 620 },
          { x: 60, y: 620 },
        ],
      },
      elementIds: ['seedel0001', 'seedel0003', 'seedel0006'],
    },
    rectContainer(
      'seedcon003',
      '起手',
      'seedcat003',
      1,
      2,
      { x: 780, y: 60, width: 400, height: 420 },
      ['seedel0008', 'seedel0010'],
      '拔刀前的准备姿势。',
    ),
  ];

  const elements: CanvasElement[] = [
    {
      id: 'seedel0001',
      type: 'image',
      x: 80,
      y: 80,
      width: imageA.pixelWidth,
      height: imageA.pixelHeight,
      z: 1,
      fileName: imageA.fileName,
      originalName: imageA.originalName,
      pixelWidth: imageA.pixelWidth,
      pixelHeight: imageA.pixelHeight,
      byteSize: imageA.byteSize,
    },
    {
      id: 'seedel0002',
      type: 'text',
      x: 440,
      y: 120,
      width: 260,
      height: 70,
      z: 4,
      text: '领口这里收窄了两指',
      size: 'body',
      bold: false,
      color: 'default',
    },
    {
      id: 'seedel0003',
      type: 'text',
      x: 440,
      y: 220,
      width: 260,
      height: 70,
      z: 5,
      text: '腰带比设定图高一点',
      size: 'emphasis',
      bold: true,
      color: 'accent',
    },
    {
      id: 'seedel0004',
      type: 'arrow',
      x: 400,
      y: 150,
      width: 40,
      height: 10,
      z: 6,
      start: { x: 400, y: 160 },
      end: { x: 440, y: 150 },
      label: '收窄两指',
      startElementId: 'seedel0001',
      endElementId: 'seedel0002',
    },
    {
      id: 'seedel0005',
      type: 'termCard',
      x: 80,
      y: 520,
      width: 200,
      height: 72,
      z: 7,
      termId: termHakama,
    },
    {
      id: 'seedel0006',
      type: 'termCard',
      x: 440,
      y: 520,
      width: 200,
      height: 72,
      z: 8,
      termId: termHakama,
    },
    {
      id: 'seedel0007',
      type: 'termCard',
      x: 80,
      y: 640,
      width: 200,
      height: 72,
      z: 9,
      termId: termTasuki,
    },
    {
      id: 'seedel0008',
      type: 'image',
      x: 800,
      y: 80,
      width: imageB.pixelWidth,
      height: imageB.pixelHeight,
      z: 2,
      fileName: imageB.fileName,
      originalName: imageB.originalName,
      pixelWidth: imageB.pixelWidth,
      pixelHeight: imageB.pixelHeight,
      byteSize: imageB.byteSize,
    },
    {
      id: 'seedel0009',
      type: 'text',
      x: 800,
      y: 360,
      width: 260,
      height: 70,
      z: 10,
      text: '背面下摆的开衩还没确认',
      size: 'annotation',
      bold: false,
      color: 'muted',
    },
    {
      id: 'seedel0010',
      type: 'arrow',
      x: 800,
      y: 320,
      width: 0,
      height: 40,
      z: 11,
      start: { x: 800, y: 320 },
      end: { x: 800, y: 360 },
      label: '',
      startElementId: 'seedel0008',
      endElementId: 'seedel0009',
    },
  ];

  const meta = {
    ...bundle.meta,
    coverElementId: 'seedel0001',
    updatedAt: new Date().toISOString(),
  };
  const doc: CanvasDoc = { characterId, categories, containers, elements };
  await service.characters.save(characterId, { meta, doc });

  const summary = summarizeCharacter(meta, doc);
  log(
    `[seed] 数据根：${service.root}\n` +
      `[seed] 示例角色：${summary.name}（id=${characterId}）\n` +
      `[seed] 服装 ${summary.outfitCount} 套 · 动作 ${summary.actionCount} 个 · 类别 ${summary.categoryCount} 个 · 元素 ${summary.elementCount} 个\n` +
      `[seed] 总进度 ${summary.progress}% · 未归档 ${summary.unarchivedCount} 个 · 词条 ${SEED_TERMS.length} 个`,
  );

  return {
    skipped: false,
    dataRoot: service.root,
    characterId,
    termIds: [...termIdBySeedId.values()],
    summary,
  };
}

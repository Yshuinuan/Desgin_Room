/**
 * 报告页的副作用（任务书 R7–R10、AC1、AC4、AC7–AC9）：
 * - 章 / 节排序：走 P0 `characterActions.commit`（进撤销栈 + 防抖落盘），drop 后立即落盘；
 * - 导出：P0 `window.qws.export.chooseDirectory / writeReport`，不自己写 fs；
 * - 复制：同一份 Markdown 正文写入系统剪贴板；
 * - 缺图探针：导出前用 `<img>` 探测，命中则正文写占位。
 * 不读写文件、不联网；页面只负责 toast。
 */

import { characterImageUrl } from '../../../shared/urls';
import type { WriteReportInput } from '../../../shared/ipc';
import { characterActions, getQws, unwrap, useCharacterStore } from '../../stores';
import {
  buildReportAssets,
  buildReportFileName,
  buildReportImagePayload,
  buildReportMarkdown,
} from './reportMarkdown';
import type { ReportModel } from './reportModel';
import {
  applyOrdersById,
  planCategoryOrder,
  planContainerOrder,
  type DropPosition,
} from './reportOrder';

export interface ExportInput {
  characterId: string;
  characterName: string;
  report: ReportModel;
  generatedAt: Date;
  dataVersion: number;
}

export type ExportOutcome =
  | { status: 'canceled' }
  | {
      status: 'success';
      path: string;
      imageCount: number;
      /** 已知缺失的入库文件名（导出正文已写占位）。 */
      missingImages: string[];
    }
  | { status: 'error'; message: string };

export interface CopyInput {
  characterId: string;
  report: ReportModel;
  generatedAt: Date;
  dataVersion: number;
}

export interface CopyOutcome {
  ok: boolean;
  message?: string;
}

/* ------------------------------- 章 / 节排序 ------------------------------- */

/** 章排序写回 `category.order`；返回是否真的发生了修改。 */
export function commitChapterReorder(
  movingId: string,
  targetId: string,
  position: DropPosition,
): boolean {
  const doc = useCharacterStore.getState().doc;
  if (!doc) return false;
  const orderedIds = planCategoryOrder(doc.categories, movingId, targetId, position);
  if (!orderedIds) return false;
  characterActions.commit((draft) => {
    applyOrdersById(draft.categories, orderedIds);
  });
  // 立刻落盘：刷新 / 关页面后顺序保持（AC9）；失败由保存状态提示与重试接管。
  void characterActions.forceSave();
  return true;
}

/** 节排序写回 `container.order`（仅同章内）；返回是否真的发生了修改。 */
export function commitSectionReorder(
  categoryId: string,
  movingId: string,
  targetId: string,
  position: DropPosition,
): boolean {
  const doc = useCharacterStore.getState().doc;
  if (!doc) return false;
  const orderedIds = planContainerOrder(doc.containers, categoryId, movingId, targetId, position);
  if (!orderedIds) return false;
  characterActions.commit((draft) => {
    applyOrdersById(draft.containers, orderedIds);
  });
  void characterActions.forceSave();
  return true;
}

/* --------------------------------- 导出 ---------------------------------- */

/**
 * 选目录 → 探针缺图 → 生成 Markdown + 图片清单 → P0 主进程写 `assets/` 与 `.md`。
 * 主进程返回 probe 未发现的额外缺图时，用占位重建并二次写同一文件；二次写失败不阻断第一次成功结果。
 */
export async function exportReport(input: ExportInput): Promise<ExportOutcome> {
  let directory: string | null;
  try {
    const chosen = await getQws().export.chooseDirectory();
    if (!chosen.ok) return { status: 'error', message: chosen.error.message };
    directory = chosen.data;
  } catch (error) {
    return { status: 'error', message: errorMessage(error) };
  }
  if (!directory) return { status: 'canceled' };

  const plan = buildReportAssets(input.report);
  const missing = await probeMissingImages(input.report, input.characterId);
  const images = buildReportImagePayload(plan);

  const buildPayload = (): WriteReportInput => ({
    characterId: input.characterId,
    directory: directory as string,
    fileName: buildReportFileName(input.characterName, new Date()),
    markdown: buildReportMarkdown({
      report: input.report,
      generatedAt: input.generatedAt,
      dataVersion: input.dataVersion,
      missingFileNames: missing,
      assets: plan,
    }),
    images,
  });

  try {
    let result = unwrap(await getQws().export.writeReport(buildPayload()));
    const unexpected = result.missingImages.filter((fileName) => !missing.has(fileName));
    if (unexpected.length > 0) {
      for (const fileName of unexpected) missing.add(fileName);
      try {
        result = unwrap(await getQws().export.writeReport(buildPayload()));
      } catch {
        // 二次写失败不阻断已成功的导出（任务书确认口径 6）：保留第一次结果，仅提示缺图。
      }
    }
    return {
      status: 'success',
      path: result.path,
      imageCount: result.imageCount,
      missingImages: [...missing].sort(),
    };
  } catch (error) {
    return { status: 'error', message: errorMessage(error) };
  }
}

/** 复制 Markdown（与导出共用同一 builder、同一生成时间）。 */
export async function copyReportMarkdown(input: CopyInput): Promise<CopyOutcome> {
  try {
    const plan = buildReportAssets(input.report);
    const missing = await probeMissingImages(input.report, input.characterId);
    const markdown = buildReportMarkdown({
      report: input.report,
      generatedAt: input.generatedAt,
      dataVersion: input.dataVersion,
      missingFileNames: missing,
      assets: plan,
    });
    const copied = await writeClipboard(markdown);
    return copied ? { ok: true } : { ok: false, message: '系统剪贴板不可用' };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/* ------------------------------- 缺图探针 -------------------------------- */

/**
 * 用渲染层 `<img>` 探测角色图片是否可加载（qws:// 协议）。
 * 超时按「可用」处理——写盘结果会再兜底；只有明确 onerror 才判缺失。
 */
export async function probeMissingImages(
  report: ReportModel,
  characterId: string,
): Promise<Set<string>> {
  const fileNames = collectImageFileNames(report);
  if (fileNames.length === 0) return new Set();
  if (typeof Image === 'undefined') return new Set();

  const checks = await Promise.all(
    fileNames.map(async (fileName) => {
      const loadable = await canLoadImage(characterImageUrl(characterId, fileName));
      return [fileName, loadable] as const;
    }),
  );
  return new Set(checks.filter(([, loadable]) => !loadable).map(([fileName]) => fileName));
}

function collectImageFileNames(report: ReportModel): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const addSection = (images: ReportModel['chapters'][number]['sections'][number]['images']): void => {
    for (const image of images) {
      if (!image.fileName || seen.has(image.fileName)) continue;
      seen.add(image.fileName);
      result.push(image.fileName);
    }
  };
  for (const chapter of report.chapters) {
    for (const section of chapter.sections) {
      addSection(section.images);
      for (const subsection of section.subsections) addSection(subsection.images);
    }
  }
  return result;
}

function canLoadImage(url: string, timeoutMs = 4000): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const image = new Image();
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (loadable: boolean): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(loadable);
    };
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    timer = setTimeout(() => finish(true), timeoutMs);
    image.src = url;
  });
}

/* -------------------------------- 剪贴板 --------------------------------- */

async function writeClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 剪贴板权限 / 非安全上下文：回落到 execCommand。
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

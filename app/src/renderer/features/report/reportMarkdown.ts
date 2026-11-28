/**
 * Markdown 导出（01 §10.7；任务书 R7、R8）：纯文本拼接，不引 Markdown 渲染库、不碰 fs。
 *
 * - 图片资源计划：按首次出现顺序编号、同一入库文件只导一份、导出名清洗成无空格；
 * - 正文：标题层级 + 列表为主，用户文本做 Markdown 转义、保留换行；
 * - 缺图留 `[图片缺失：原文件名]` 占位，不中断；
 * - 文末写生成时间与数据版本号。
 */

import { fileExtension, sanitizeFileBaseName } from '../../../shared/ids';
import type {
  ReportModel,
  ReportSection,
  ReportSubsection,
  ReportTerm,
} from './reportModel';
import {
  EMPTY_SECTION_HINT,
  EMPTY_SUBSECTION_HINT,
  NO_CHAPTER_HINT,
  UNARCHIVED_TITLE,
  unarchivedCountText,
  unassignedContainerText,
} from './reportModel';

/** 导出到 `assets/` 的一张图片；`fileName` 是角色 `图片/` 下的入库名，`exportName` 是导出名。 */
export interface ReportAsset {
  /** 首次出现序号，从 1 开始。 */
  index: number;
  fileName: string;
  exportName: string;
  /** 正文引用的相对路径，如 `assets/1-领口局部.png`。 */
  relativePath: string;
}

export interface ReportAssetPlan {
  assets: ReportAsset[];
  byFileName: Map<string, ReportAsset>;
}

export interface BuildReportMarkdownOptions {
  report: ReportModel;
  generatedAt: Date;
  dataVersion: number;
  /** 导出 / 复制默认带英文别名；预览不生成 Markdown，不用这个开关。 */
  includeEnglishAliases?: boolean;
  /** 已知缺失的入库文件名（探针或主进程返回）；命中时写占位而不是图片链接。 */
  missingFileNames?: ReadonlySet<string>;
  /** 可复用的资源计划；导出与复制用同一份，保证路径一致。 */
  assets?: ReportAssetPlan;
}

/** 资源计划：章节 → 节 → 直属图片 → 子小节图片的顺序首次出现，同一入库文件只保留一份。 */
export function buildReportAssets(report: ReportModel): ReportAssetPlan {
  const assets: ReportAsset[] = [];
  const byFileName = new Map<string, ReportAsset>();
  const addSection = (section: ReportSection | ReportSubsection): void => {
    for (const image of section.images) {
      if (!image.fileName || byFileName.has(image.fileName)) continue;
      const index = assets.length + 1;
      const exportName = buildExportImageName(index, image.fileName, image.originalName);
      const asset: ReportAsset = {
        index,
        fileName: image.fileName,
        exportName,
        relativePath: `assets/${exportName}`,
      };
      assets.push(asset);
      byFileName.set(image.fileName, asset);
    }
  };
  for (const chapter of report.chapters) {
    for (const section of chapter.sections) {
      addSection(section);
      for (const subsection of section.subsections) addSection(subsection);
    }
  }
  return { assets, byFileName };
}

/**
 * 图片导出名：`<序号>-<原文件名清洗>.<ext>`。
 * 空格换 `-`；扩展名以入库文件名为准（原文件名只用于可读部分），都没有时回落 `png`。
 */
export function buildExportImageName(
  index: number,
  fileName: string,
  originalName: string,
): string {
  const sourceExtension = fileExtension(fileName);
  const originalExtension = fileExtension(originalName);
  const extension = sourceExtension || originalExtension || 'png';
  let base = originalName.trim();
  if (originalExtension && base.toLowerCase().endsWith(`.${originalExtension}`)) {
    base = base.slice(0, base.length - originalExtension.length - 1);
  }
  const safeBase = sanitizeFileBaseName(base || '图片').replace(/\s+/g, '-');
  return `${index}-${safeBase}.${extension}`;
}

/** `报告-<清洗角色名>-<YYYYMMDD>.md`。 */
export function buildReportFileName(characterName: string, date: Date): string {
  const safeName = sanitizeFileBaseName(characterName || '未命名');
  return `报告-${safeName}-${formatReportDateCompact(date)}.md`;
}

/** 本地时间 `YYYY-MM-DD HH:mm`。 */
export function formatReportDateTime(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** 本地时间 `YYYYMMDD`（文件名用）。 */
export function formatReportDateCompact(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

/**
 * Markdown 转义：
 * - 行内转义会改变格式的字符（反斜杠、代码、强调、链接、HTML、表格、删除线、实体）；
 * - 行首转义会变成标题 / 引用 / 列表 / 分隔线 / setext 下划线的标记。
 * 目标：用户写的纯文本在任意常见 Markdown 编辑器里都按原样显示。
 */
export function escapeMarkdownText(raw: string): string {
  return raw
    .split('\n')
    .map((line) => {
      let escaped = line.replace(/([\\`*_[\]<>|~&])/g, '\\$1');
      escaped = escaped.replace(/^(\s*)([#>+\-])(?=\s|$)/, '$1\\$2');
      escaped = escaped.replace(/^(\s*)(\d+)([.)])(?=\s|$)/, '$1$2\\$3');
      escaped = escaped.replace(/^(\s*)(=+)\s*$/, '$1\\$2');
      escaped = escaped.replace(/^(\s*)(-(?:[ \t]*-){2,})[ \t]*$/, '$1\\$2');
      return escaped;
    })
    .join('\n');
}

/** 图片链接目标：只编码会破坏 Markdown 链接的字符，中文保持可读。 */
export function escapeMarkdownDestination(relativePath: string): string {
  return relativePath.replace(/[%()<>#?\[\]\\\s]/g, (char) => {
    // 不用 encodeURIComponent：它会放过 `(` `)` `'` `!` `*`，其中括号会截断链接目标。
    return `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;
  });
}

/** 生成完整 Markdown 正文；以换行结尾，复制与写盘内容完全一致。 */
export function buildReportMarkdown(options: BuildReportMarkdownOptions): string {
  const {
    report,
    generatedAt,
    dataVersion,
    includeEnglishAliases = true,
    missingFileNames = new Set<string>(),
    assets = buildReportAssets(report),
  } = options;

  const lines: string[] = [];
  const push = (...next: string[]): void => {
    lines.push(...next);
  };

  push(`# ${escapeMarkdownText(report.header.name)} · 结构报告`, '');

  const info: string[] = [];
  info.push(`品类：${escapeMarkdownText(report.header.kindName)}`);
  if (report.header.source) info.push(`出处：${escapeMarkdownText(report.header.source)}`);
  if (report.header.tags.length > 0) {
    info.push(`标签：${report.header.tags.map((tag) => escapeMarkdownText(tag)).join(' / ')}`);
  }
  if (report.header.summary) info.push(`一句话：${escapeMarkdownText(report.header.summary)}`);
  if (info.length > 0) push(...info.map((line) => `- ${line}`), '');

  // 角色保留旧统计行；奇物显示全部类别数（含停用），与首页卡片 categoryCount 一致。
  const stats =
    report.header.kindId === 'character'
      ? `服装 ${report.header.outfitCount} 套 · 动作 ${report.header.actionCount} 个 / 图片 ${report.header.imageCount} 张`
      : `类别 ${report.header.categoryCount} 个 / 图片 ${report.header.imageCount} 张`;
  push(stats, '');

  if (report.chapters.length === 0) {
    push(NO_CHAPTER_HINT, '');
  }

  for (const chapter of report.chapters) {
    push(
      `## 第 ${chapter.number} 章 ${escapeMarkdownText(chapter.title)}（${escapeMarkdownText(chapter.kindLabel)}）｜拆解 ${chapter.progress.checked}/${chapter.progress.total}`,
      '',
    );
    if (chapter.sections.length === 0) push('（本章还没有容器）', '');
    for (const section of chapter.sections) {
      push(`### ${section.number} ${escapeMarkdownText(section.title)}`, '');
      pushSectionBody(push, section, assets, missingFileNames, includeEnglishAliases);
      if (section.isEmpty) push(EMPTY_SECTION_HINT, '');

      for (const subsection of section.subsections) {
        push(`#### ${subsection.number} ${escapeMarkdownText(subsection.title)}`, '');
        pushSectionBody(push, subsection, assets, missingFileNames, includeEnglishAliases);
        if (subsection.isEmpty) push(EMPTY_SUBSECTION_HINT, '');
      }
    }

    if (chapter.done) push('**已拆完**', '');
    else {
      push(
        `**未拆完** —— ${chapter.uncheckedItemNames
          .map((name) => escapeMarkdownText(name))
          .join('、')}`,
        '',
      );
    }
  }

  if (report.unarchived) {
    push(`## ${UNARCHIVED_TITLE}`, '');
    push(`没有关联任何容器的元素，共 ${report.unarchived.count} 个。`, '');
    push(unarchivedCountText(report.unarchived.counts), '');
    if (report.unarchived.imageNames.length > 0) {
      push(
        `图片原文件名：${report.unarchived.imageNames
          .map((name) => escapeMarkdownText(name))
          .join('、')}`,
        '',
      );
    }
  }

  const unassigned = unassignedContainerText(report.unassignedContainerCount);
  if (unassigned) push(`> ${unassigned}`, '');

  push('---', '', `生成时间：${formatReportDateTime(generatedAt)}`, `数据版本：${dataVersion}`);

  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

type MarkdownPush = (...next: string[]) => void;

/** 节 / 小节的直属内容（备注 → 图片 → 文字 → 标注 → 涉及词条）；子小节由外层另起标题。 */
function pushSectionBody(
  push: MarkdownPush,
  section: ReportSection | ReportSubsection,
  assets: ReportAssetPlan,
  missingFileNames: ReadonlySet<string>,
  includeEnglishAliases: boolean,
): void {
  if (section.note) push(blockquote(section.note), '');

  if (section.images.length > 0) {
    push('**图片**', '');
    for (const image of section.images) {
      push(`- 图 ${image.number} · ${escapeMarkdownText(image.displayName)}`);
      const asset = assets.byFileName.get(image.fileName);
      if (!asset || missingFileNames.has(image.fileName)) {
        push(`  [图片缺失：${image.displayName}]`);
      } else {
        push(
          `  ![图 ${image.number} · ${escapeMarkdownText(image.displayName)}](${escapeMarkdownDestination(
            asset.relativePath,
          )})`,
        );
      }
    }
    push('');
  }

  if (section.texts.length > 0) {
    push('**文字**', '');
    for (const text of section.texts) {
      text.lines.forEach((line, index) => {
        const prefix = index === 0 ? '- ' : '  ';
        const hardBreak = index < text.lines.length - 1 ? '  ' : '';
        push(`${prefix}${escapeMarkdownText(line)}${hardBreak}`);
      });
    }
    push('');
  }

  if (section.arrows.length > 0) {
    push('**标注**', '');
    for (const arrow of section.arrows) {
      push(`- ${escapeMarkdownText(arrow.text)}`);
    }
    push('');
  }

  if (section.terms.length > 0) {
    push(
      `**涉及词条**：${section.terms.map((term) => formatTermName(term, includeEnglishAliases)).join('、')}`,
      '',
    );
  }
}

function formatTermName(term: ReportTerm, includeEnglishAliases: boolean): string {
  const name = escapeMarkdownText(term.name);
  if (includeEnglishAliases && term.alias) {
    return `${name}（${escapeMarkdownText(term.alias)}）`;
  }
  return name;
}

function blockquote(raw: string): string {
  return raw
    .split('\n')
    .map((line) => (line.length === 0 ? '>' : `> ${escapeMarkdownText(line)}`))
    .join('\n');
}

/** 导出图片清单（给 `window.qws.export.writeReport` 用）。 */
export function buildReportImagePayload(
  plan: ReportAssetPlan,
): Array<{ fileName: string; exportName: string }> {
  return plan.assets.map((asset) => ({
    fileName: asset.fileName,
    exportName: asset.exportName,
  }));
}

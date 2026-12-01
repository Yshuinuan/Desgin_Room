/**
 * P3d 词条图库的纯逻辑（08 §3–§9）：视图偏好、筛选/排序、待归类分区、
 * 分页、归属截断、导入分流、选择集与删除确认文案。
 *
 * 这里不碰 DOM / IPC，便于单测；缩略图 URL 直接用 P0d 返回值，不在此拼路径。
 */

import type { ImageLibraryItem, ImportedImage } from '../../../shared/ipc';
import type { TermWithStats } from '../../../shared/types';

export type TermsView = 'list' | 'gallery';

export const TERMS_VIEW_STORAGE_KEY = 'qws.terms.view';
export const GALLERY_PAGE_SIZE = 60;
export const GALLERY_REFERENCE_PREVIEW_LIMIT = 3;

/** 从 localStorage 读出的字符串 → 视图；未知 / 空一律列表（默认）。 */
export function parseTermsView(value: string | null | undefined): TermsView {
  return value === 'gallery' ? 'gallery' : 'list';
}

/* ------------------------------------------------------------------ */
/* 词条筛选 / 文件名 / 排序                                            */
/* ------------------------------------------------------------------ */

export type GalleryTermFilter =
  | { scope: 'all' }
  | { scope: 'orphan' }
  | { scope: 'term'; termId: string };

export type GallerySortMode = 'recent' | 'name';

export interface GalleryFilters {
  term: GalleryTermFilter;
  fileNameQuery: string;
  sort: GallerySortMode;
}

export const DEFAULT_GALLERY_FILTERS: GalleryFilters = {
  term: { scope: 'all' },
  fileNameQuery: '',
  sort: 'recent',
};

const nameCollator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'base' });

function compareNames(a: string, b: string): number {
  const primary = nameCollator.compare(a, b);
  return primary !== 0 ? primary : a.localeCompare(b);
}

export function isGalleryOrphan(item: ImageLibraryItem): boolean {
  return !item.missing && item.references.length === 0;
}

export function isGalleryAssigned(item: ImageLibraryItem): boolean {
  return item.references.length > 0;
}

function itemTimestamp(item: ImageLibraryItem): number {
  const raw = item.addedAt ?? item.mtime;
  if (!raw) return 0;
  const value = Date.parse(raw);
  return Number.isFinite(value) ? value : 0;
}

function itemName(item: ImageLibraryItem): string {
  return item.originalName || item.fileName;
}

/** 时间倒序；拿不到 addedAt/mtime 的排最后，再按文件名稳定排序。 */
export function sortGalleryImages(
  images: readonly ImageLibraryItem[],
  sort: GallerySortMode,
): ImageLibraryItem[] {
  const copy = images.slice();
  if (sort === 'name') {
    copy.sort((a, b) => compareNames(itemName(a), itemName(b)) || compareNames(a.fileName, b.fileName));
    return copy;
  }
  copy.sort(
    (a, b) =>
      itemTimestamp(b) - itemTimestamp(a) ||
      compareNames(itemName(a), itemName(b)) ||
      compareNames(a.fileName, b.fileName),
  );
  return copy;
}

export function galleryImageMatchesTermFilter(
  item: ImageLibraryItem,
  filter: GalleryTermFilter,
): boolean {
  if (filter.scope === 'all') return true;
  if (filter.scope === 'orphan') return isGalleryOrphan(item);
  return item.references.some((reference) => reference.termId === filter.termId);
}

export function galleryImageMatchesFileName(item: ImageLibraryItem, query: string): boolean {
  const needle = query.normalize('NFKC').trim().toLowerCase();
  if (needle.length === 0) return true;
  return [item.originalName, item.fileName]
    .join('\n')
    .normalize('NFKC')
    .toLowerCase()
    .includes(needle);
}

export function filterGalleryImages(
  images: readonly ImageLibraryItem[],
  filters: GalleryFilters,
): ImageLibraryItem[] {
  const filtered = images.filter(
    (item) =>
      galleryImageMatchesTermFilter(item, filters.term) &&
      galleryImageMatchesFileName(item, filters.fileNameQuery),
  );
  return sortGalleryImages(filtered, filters.sort);
}

/* ------------------------------------------------------------------ */
/* 分区 / 分页                                                        */
/* ------------------------------------------------------------------ */

export type GallerySectionKey = 'orphan' | 'assigned';

export interface GallerySection {
  key: GallerySectionKey;
  title: string;
  total: number;
  images: ImageLibraryItem[];
}

export type GalleryPageEntry =
  | { type: 'header'; key: GallerySectionKey; title: string; total: number }
  | { type: 'image'; key: GallerySectionKey; image: ImageLibraryItem };

export interface GalleryPage {
  page: number;
  pageCount: number;
  totalImages: number;
  entries: GalleryPageEntry[];
}

export const GALLERY_SECTION_TITLES: Record<GallerySectionKey, string> = {
  orphan: '待归类',
  assigned: '已归类',
};

/** 先待归类、后已归类；两个分区都有标题。 */
export function buildGallerySections(
  images: readonly ImageLibraryItem[],
  filters: GalleryFilters,
): GallerySection[] {
  const filtered = filterGalleryImages(images, filters);
  const orphan = filtered.filter(isGalleryOrphan);
  const assigned = filtered.filter(isGalleryAssigned);
  return [
    {
      key: 'orphan',
      title: GALLERY_SECTION_TITLES.orphan,
      total: orphan.length,
      images: orphan,
    },
    {
      key: 'assigned',
      title: GALLERY_SECTION_TITLES.assigned,
      total: assigned.length,
      images: assigned,
    },
  ].filter((section) => section.images.length > 0) as GallerySection[];
}

/**
 * 分页：按过滤后图片数量分页（标题不占页容量）；页码越界回退到最后一页。
 * 只返回当前页条目，组件因此只渲染 60 张卡。
 */
export function paginateGallerySections(
  sections: readonly GallerySection[],
  pageIndex: number,
  pageSize: number = GALLERY_PAGE_SIZE,
): GalleryPage {
  const size = Math.max(1, Math.floor(pageSize));
  const totalImages = sections.reduce((sum, section) => sum + section.images.length, 0);
  const pageCount = Math.max(1, Math.ceil(totalImages / size));
  const page = Math.min(Math.max(0, Math.floor(pageIndex)), pageCount - 1);
  const start = page * size;
  const end = start + size;
  const entries: GalleryPageEntry[] = [];
  let cursor = 0;

  for (const section of sections) {
    let headerWritten = false;
    for (const image of section.images) {
      if (cursor >= start && cursor < end) {
        if (!headerWritten) {
          entries.push({
            type: 'header',
            key: section.key,
            title: section.title,
            total: section.total,
          });
          headerWritten = true;
        }
        entries.push({ type: 'image', key: section.key, image });
      }
      cursor += 1;
    }
  }

  return { page, pageCount, totalImages, entries };
}

/* ------------------------------------------------------------------ */
/* 卡片归属 / 选择 / 删除确认                                          */
/* ------------------------------------------------------------------ */

export function galleryReferenceSummary(
  item: ImageLibraryItem,
  limit: number = GALLERY_REFERENCE_PREVIEW_LIMIT,
): { visible: string[]; hidden: number; pending: boolean } {
  const names = item.references.map((reference) => reference.termName);
  const visible = names.slice(0, Math.max(0, limit));
  return {
    visible,
    hidden: Math.max(0, names.length - visible.length),
    pending: isGalleryOrphan(item),
  };
}

/** 保留顺序切换选择；返回新 Set，不修改入参。 */
export function toggleGallerySelection(
  selected: ReadonlySet<string>,
  fileName: string,
  checked?: boolean,
): Set<string> {
  const next = new Set(selected);
  const shouldSelect = checked ?? !next.has(fileName);
  if (shouldSelect) next.add(fileName);
  else next.delete(fileName);
  return next;
}

export function selectedGalleryItems(
  images: readonly ImageLibraryItem[],
  selected: ReadonlySet<string>,
): ImageLibraryItem[] {
  return images.filter((item) => selected.has(item.fileName));
}

export interface GalleryDeleteSummary {
  imageCount: number;
  referencedImageCount: number;
  orphanImageCount: number;
  referenceCount: number;
  uniqueTermCount: number;
}

export function summarizeGalleryDelete(
  images: readonly ImageLibraryItem[],
  fileNames: readonly string[],
): GalleryDeleteSummary {
  const wanted = new Set(fileNames);
  const items = images.filter((item) => wanted.has(item.fileName));
  const termIds = new Set<string>();
  let referencedImageCount = 0;
  let orphanImageCount = 0;
  let referenceCount = 0;
  for (const item of items) {
    if (item.references.length > 0) {
      referencedImageCount += 1;
      referenceCount += item.references.length;
      for (const reference of item.references) termIds.add(reference.termId);
    } else {
      orphanImageCount += 1;
    }
  }
  return {
    imageCount: items.length,
    referencedImageCount,
    orphanImageCount,
    referenceCount,
    uniqueTermCount: termIds.size,
  };
}

/** 删除确认文案：已归类必须写引用数，且明确不可恢复（08 §8）。 */
export function galleryDeleteConfirmMessage(
  images: readonly ImageLibraryItem[],
  fileNames: readonly string[],
): string {
  const summary = summarizeGalleryDelete(images, fileNames);
  if (summary.imageCount === 0) return '';
  if (summary.referencedImageCount === 0) {
    return `删除 ${summary.imageCount} 张图片，不可恢复。`;
  }
  if (summary.imageCount === 1) {
    return `这张图被 ${summary.referenceCount} 个词条引用，删除会一起移除；文件会被永久删除，不可恢复。`;
  }
  const base = `选中的 ${summary.imageCount} 张图片中，${summary.referencedImageCount} 张已被词条引用（涉及 ${summary.uniqueTermCount} 个词条），删除会一起移除`;
  return summary.orphanImageCount > 0
    ? `${base}；其余 ${summary.orphanImageCount} 张一并删除。不可恢复。`
    : `${base}。不可恢复。`;
}

/* ------------------------------------------------------------------ */
/* 导入分流                                                           */
/* ------------------------------------------------------------------ */

export interface GalleryImportPlan {
  mode: 'none' | 'single' | 'multi';
  /** 去重后的导入结果（同一个 fileName 只留第一次）。 */
  unique: ImportedImage[];
  /** fileName → originalName，供 assignImages 使用。 */
  originalNames: Record<string, string>;
  /** 超过 20MB 的图片（仍入库，只提示）。 */
  oversize: ImportedImage[];
}

/** 同一图多次导入只算一张（P0d 同内容复用同一个 fileName；AC11）。 */
export function planGalleryImport(imported: readonly ImportedImage[]): GalleryImportPlan {
  const seen = new Set<string>();
  const unique: ImportedImage[] = [];
  const originalNames: Record<string, string> = {};
  const oversize: ImportedImage[] = [];
  for (const image of imported) {
    if (seen.has(image.fileName)) continue;
    seen.add(image.fileName);
    unique.push(image);
    originalNames[image.fileName] = image.originalName;
    if (image.oversize) oversize.push(image);
  }
  return {
    mode: unique.length === 0 ? 'none' : unique.length === 1 ? 'single' : 'multi',
    unique,
    originalNames,
    oversize,
  };
}

/* ------------------------------------------------------------------ */
/* 词条筛选 / 标签                                                     */
/* ------------------------------------------------------------------ */

export function termMatchesGalleryQuery(
  term: Pick<TermWithStats, 'name' | 'aliases'>,
  query: string,
): boolean {
  const needle = query.normalize('NFKC').trim().toLowerCase();
  if (needle.length === 0) return true;
  return [term.name, ...term.aliases]
    .join('\n')
    .normalize('NFKC')
    .toLowerCase()
    .includes(needle);
}

export function filterGalleryTerms<T extends Pick<TermWithStats, 'name' | 'aliases'>>(
  terms: readonly T[],
  query: string,
  limit = 60,
): T[] {
  return terms.filter((term) => termMatchesGalleryQuery(term, query)).slice(0, limit);
}

export function galleryTermFilterLabel(
  filter: GalleryTermFilter,
  terms: readonly Pick<TermWithStats, 'id' | 'name'>[],
): string {
  if (filter.scope === 'all') return '全部图片';
  if (filter.scope === 'orphan') return '待归类';
  return terms.find((term) => term.id === filter.termId)?.name ?? '词条已删除';
}

export function galleryTermImageCount(
  images: readonly ImageLibraryItem[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const image of images) {
    for (const reference of image.references) {
      counts.set(reference.termId, (counts.get(reference.termId) ?? 0) + 1);
    }
  }
  return counts;
}

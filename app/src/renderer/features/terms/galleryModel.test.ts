import { describe, expect, it } from 'vitest';

import type { ImageLibraryItem, ImportedImage } from '../../../shared/ipc';
import type { TermWithStats } from '../../../shared/types';
import {
  DEFAULT_GALLERY_FILTERS,
  GALLERY_PAGE_SIZE,
  buildGallerySections,
  filterGalleryImages,
  filterGalleryTerms,
  galleryDeleteConfirmMessage,
  galleryReferenceSummary,
  galleryTermFilterLabel,
  galleryTermImageCount,
  isGalleryAssigned,
  isGalleryOrphan,
  paginateGallerySections,
  parseTermsView,
  planGalleryImport,
  selectedGalleryItems,
  sortGalleryImages,
  summarizeGalleryDelete,
  toggleGallerySelection,
  type GalleryFilters,
} from './galleryModel';

let seq = 0;
function image(partial: Partial<ImageLibraryItem> & Pick<ImageLibraryItem, 'fileName'>): ImageLibraryItem {
  seq += 1;
  return {
    originalName: partial.fileName,
    missing: false,
    references: [],
    thumbnailUrl: null,
    ...partial,
    fileName: partial.fileName,
  };
}

function ref(termId: string, termName: string) {
  return { termId, termName };
}

function filters(partial: Partial<GalleryFilters> = {}): GalleryFilters {
  return { ...DEFAULT_GALLERY_FILTERS, ...partial };
}

let termSeq = 0;
function term(name: string, aliases: string[] = []): TermWithStats {
  termSeq += 1;
  return {
    id: `term-${termSeq}`,
    name,
    aliases,
    kind: 'other',
    summary: '',
    points: [],
    images: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    referenceCount: 0,
  };
}

function imported(partial: Partial<ImportedImage> & Pick<ImportedImage, 'fileName'>): ImportedImage {
  return {
    originalName: partial.originalName ?? partial.fileName,
    pixelWidth: 1,
    pixelHeight: 1,
    byteSize: 1,
    oversize: false,
    url: `qws://term/${partial.fileName}`,
    ...partial,
    fileName: partial.fileName,
  };
}

const hakama = image({
  fileName: 'hakama-a1.png',
  originalName: '袴.png',
  references: [ref('t1', '袴')],
  addedAt: '2026-01-03T00:00:00.000Z',
  thumbnailUrl: 'qws://term-thumb/hakama-a1.png',
});
const shared = image({
  fileName: 'shared-b2.png',
  originalName: '共享立绘.png',
  references: [ref('t1', '袴'), ref('t2', '巫女服')],
  addedAt: '2026-01-02T00:00:00.000Z',
});
const orphan = image({
  fileName: 'orphan-c3.png',
  originalName: '待归类图.png',
  mtime: '2026-01-01T00:00:00.000Z',
});
const missing = image({
  fileName: 'missing-d4.png',
  originalName: '缺失图.png',
  missing: true,
  references: [ref('t2', '巫女服')],
});

describe('视图偏好（AC1）', () => {
  it('默认列表，gallery 才恢复图片', () => {
    expect(parseTermsView(null)).toBe('list');
    expect(parseTermsView('')).toBe('list');
    expect(parseTermsView('list')).toBe('list');
    expect(parseTermsView('gallery')).toBe('gallery');
    expect(parseTermsView('unknown')).toBe('list');
  });
});

describe('图库筛选与排序（AC2/AC3、R2）', () => {
  it('待归类 = 无引用且文件存在；missing 引用算已归类', () => {
    expect(isGalleryOrphan(orphan)).toBe(true);
    expect(isGalleryOrphan(missing)).toBe(false);
    expect(isGalleryAssigned(missing)).toBe(true);
    expect(isGalleryAssigned(orphan)).toBe(false);
  });

  it('按词条 / 待归类筛选', () => {
    const all = [hakama, shared, orphan, missing];
    expect(
      filterGalleryImages(all, filters({ term: { scope: 'term', termId: 't2' } })).map(
        (item) => item.fileName,
      ),
    ).toEqual(['shared-b2.png', 'missing-d4.png']);
    expect(
      filterGalleryImages(all, filters({ term: { scope: 'orphan' } })).map((item) => item.fileName),
    ).toEqual(['orphan-c3.png']);
    expect(filterGalleryImages(all, filters()).length).toBe(4);
  });

  it('文件名搜索不区分大小写，同时匹配原文件名/入库名', () => {
    expect(
      filterGalleryImages([hakama, shared], filters({ fileNameQuery: '共享' })).map(
        (item) => item.fileName,
      ),
    ).toEqual(['shared-b2.png']);
    expect(
      filterGalleryImages([hakama, shared], filters({ fileNameQuery: 'HAKAMA-A1' })).map(
        (item) => item.fileName,
      ),
    ).toEqual(['hakama-a1.png']);
  });

  it('最近添加按 addedAt，缺失用 mtime，再缺失排最后', () => {
    const noTime = image({ fileName: 'none.png', originalName: '无时间.png' });
    expect(
      sortGalleryImages([noTime, orphan, shared, hakama], 'recent').map((item) => item.fileName),
    ).toEqual(['hakama-a1.png', 'shared-b2.png', 'orphan-c3.png', 'none.png']);
  });

  it('文件名排序对中文使用本地排序，英文不区分大小写', () => {
    const lower = image({ fileName: 'a.png', originalName: 'apple.png' });
    const upper = image({ fileName: 'b.png', originalName: 'Banana.png' });
    const cherry = image({ fileName: 'c.png', originalName: 'cherry.png' });
    expect(
      sortGalleryImages([cherry, upper, lower], 'name').map((item) => item.originalName),
    ).toEqual(['apple.png', 'Banana.png', 'cherry.png']);
  });
});

describe('分区与分页（AC12、R7）', () => {
  it('先待归类后已归类，两个分区都有标题', () => {
    const sections = buildGallerySections([hakama, shared, orphan], filters());
    expect(sections.map((section) => section.key)).toEqual(['orphan', 'assigned']);
    expect(sections.map((section) => section.total)).toEqual([1, 2]);
  });

  it('每页 60；页码越界回退最后一页；只给当前页 entries', () => {
    const images = Array.from({ length: 125 }, (_, index) =>
      image({
        fileName: `img-${index}.png`,
        originalName: `图${index}.png`,
        references: [ref('t1', '袴')],
        addedAt: new Date(2026, 0, 1, 0, index).toISOString(),
      }),
    );
    const sections = buildGallerySections(images, filters());
    expect(GALLERY_PAGE_SIZE).toBe(60);
    expect(paginateGallerySections(sections, 0).entries.filter((e) => e.type === 'image')).toHaveLength(60);
    const last = paginateGallerySections(sections, 99);
    expect(last.page).toBe(2);
    expect(last.pageCount).toBe(3);
    expect(last.entries.filter((e) => e.type === 'image')).toHaveLength(5);
    const first = paginateGallerySections(sections, 0).entries[0];
    expect(first).toMatchObject({ type: 'header', key: 'assigned', total: 125 });
  });

  it('分页跨分区时保留分区标题，空图库只有 1 页', () => {
    const sections = buildGallerySections([orphan, missing, hakama], filters());
    const page0 = paginateGallerySections(sections, 0, 2);
    expect(page0.entries.map((entry) => (entry.type === 'header' ? `#${entry.key}` : entry.image.fileName))).toEqual([
      '#orphan',
      'orphan-c3.png',
      '#assigned',
      'hakama-a1.png',
    ]);
    const page1 = paginateGallerySections(sections, 1, 2);
    expect(page1.entries[0]).toMatchObject({ type: 'header', key: 'assigned', total: 2 });
    expect(page1.entries.filter((e) => e.type === 'image')).toHaveLength(1);
    const empty = paginateGallerySections([], 9);
    expect(empty).toMatchObject({ page: 0, pageCount: 1, totalImages: 0, entries: [] });
  });
});

describe('卡片归属 / 选择集（AC2/AC3、R3）', () => {
  it('归属最多 3 个 +N；待归类单独标记', () => {
    const many = image({
      fileName: 'many.png',
      references: [ref('1', 'A'), ref('2', 'B'), ref('3', 'C'), ref('4', 'D'), ref('5', 'E')],
    });
    const summary = galleryReferenceSummary(many);
    expect(summary).toMatchObject({ visible: ['A', 'B', 'C'], hidden: 2, pending: false });
    expect(galleryReferenceSummary(orphan)).toMatchObject({ visible: [], hidden: 0, pending: true });
    expect(galleryReferenceSummary(many, 2)).toMatchObject({ visible: ['A', 'B'], hidden: 3 });
  });

  it('选择集切换返回新 Set；批量选择保留跨页文件', () => {
    let selected = new Set<string>();
    selected = toggleGallerySelection(selected, hakama.fileName);
    selected = toggleGallerySelection(selected, shared.fileName);
    expect([...selected]).toEqual([hakama.fileName, shared.fileName]);
    selected = toggleGallerySelection(selected, hakama.fileName, false);
    expect([...selected]).toEqual([shared.fileName]);
    selected = toggleGallerySelection(selected, hakama.fileName, true);
    expect([...selected]).toEqual([shared.fileName, hakama.fileName]);
    expect(selectedGalleryItems([hakama, shared], selected).map((item) => item.fileName)).toEqual([
      hakama.fileName,
      shared.fileName,
    ]);
  });
});

describe('删除确认（AC9、R6）', () => {
  it('单张被 2 个词条引用写明 2 个词条', () => {
    const summary = summarizeGalleryDelete([shared], [shared.fileName]);
    expect(summary).toMatchObject({ imageCount: 1, referencedImageCount: 1, referenceCount: 2, uniqueTermCount: 2 });
    const message = galleryDeleteConfirmMessage([shared], [shared.fileName]);
    expect(message).toContain('被 2 个词条引用');
    expect(message).toContain('不可恢复');
  });

  it('待归类写「删除 N 张图片，不可恢复」', () => {
    expect(galleryDeleteConfirmMessage([orphan], [orphan.fileName])).toBe(
      '删除 1 张图片，不可恢复。',
    );
    expect(galleryDeleteConfirmMessage([orphan, image({ fileName: 'o2.png' })], ['orphan-c3.png', 'o2.png'])).toBe(
      '删除 2 张图片，不可恢复。',
    );
  });

  it('多选混合写明引用数 / 词条数 / 孤儿数', () => {
    const message = galleryDeleteConfirmMessage(
      [shared, orphan],
      [shared.fileName, orphan.fileName],
    );
    expect(message).toContain('2 张图片中，1 张已被词条引用');
    expect(message).toContain('涉及 2 个词条');
    expect(message).toContain('其余 1 张一并删除');
    expect(galleryDeleteConfirmMessage([], [])).toBe('');
  });
});

describe('导入分流（AC4/AC5/AC6/AC11、R4）', () => {
  it('单张 / 多张 / 无图三种模式', () => {
    expect(planGalleryImport([imported({ fileName: 'a.png' })]).mode).toBe('single');
    expect(planGalleryImport([imported({ fileName: 'a.png' }), imported({ fileName: 'b.png' })]).mode).toBe(
      'multi',
    );
    expect(planGalleryImport([]).mode).toBe('none');
  });

  it('同一 fileName 重复导入只算一张，并保留 originalNames 映射', () => {
    const plan = planGalleryImport([
      imported({ fileName: 'same.png', originalName: '第一次.png' }),
      imported({ fileName: 'same.png', originalName: '第二次.png' }),
    ]);
    expect(plan.mode).toBe('single');
    expect(plan.unique).toHaveLength(1);
    expect(plan.originalNames).toEqual({ 'same.png': '第一次.png' });
  });

  it('oversize 单独列出但仍入库', () => {
    const plan = planGalleryImport([
      imported({ fileName: 'big.png', oversize: true }),
      imported({ fileName: 'ok.png' }),
    ]);
    expect(plan.mode).toBe('multi');
    expect(plan.oversize.map((item) => item.fileName)).toEqual(['big.png']);
    expect(plan.unique).toHaveLength(2);
  });
});

describe('词条筛选下拉（R2/R5）', () => {
  it('名称 / 别名不区分大小写筛选，limit 生效', () => {
    const terms = [term('袴', ['hakama']), term('巫女服', ['miko']), term('云纹')];
    expect(filterGalleryTerms(terms, 'HAKAMA').map((item) => item.name)).toEqual(['袴']);
    expect(filterGalleryTerms(terms, '巫女').map((item) => item.name)).toEqual(['巫女服']);
    expect(filterGalleryTerms(terms, '')).toHaveLength(3);
    expect(filterGalleryTerms(terms, '', 2)).toHaveLength(2);
  });

  it('筛选标签和每词条图片数', () => {
    const terms = [{ id: 't1', name: '袴' }];
    expect(galleryTermFilterLabel({ scope: 'all' }, terms)).toBe('全部图片');
    expect(galleryTermFilterLabel({ scope: 'orphan' }, terms)).toBe('待归类');
    expect(galleryTermFilterLabel({ scope: 'term', termId: 't1' }, terms)).toBe('袴');
    expect(galleryTermFilterLabel({ scope: 'term', termId: 'gone' }, terms)).toBe('词条已删除');
    const counts = galleryTermImageCount([hakama, shared, missing]);
    expect(counts.get('t1')).toBe(2);
    expect(counts.get('t2')).toBe(2);
  });
});

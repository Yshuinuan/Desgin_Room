import { describe, expect, it } from 'vitest';

import { unarchivedElements } from '../../../shared/domain';
import type { ArrowElement, CanvasElement, KindConfig } from '../../../shared/types';
import {
  buildReport,
  categoryKindLabel,
  chapterChecklistText,
  formatReportArrow,
  pickEnglishAlias,
  sortArrowsForReport,
  unarchivedCountText,
  unassignedContainerText,
  UNKNOWN_TERM_NAME,
} from './reportModel';
import {
  makeDoc,
  makeEmptyDoc,
  makeLargeDoc,
  makeMeta,
  makeNestedDoc,
  makeSceneDoc,
  makeSceneMeta,
  makeTerms,
} from './reportTestFixtures';

const CUSTOM_KIND: KindConfig = {
  id: 'kind-bio',
  name: '生物',
  structure: 'loose',
  builtIn: false,
  categoryPresets: [{ id: 'main', name: '生物拆解', checklist: ['结构', '习性'] }],
  termKinds: [],
  aiPrompt: '',
  promptVersion: 1,
};

function buildFixtureReport() {
  return buildReport({ meta: makeMeta(), doc: makeDoc(), terms: makeTerms() });
}

describe('buildReport · 章与节', () => {
  it('章 = 启用类别按 order，停用类别不出现；章号按启用类别连续编号', () => {
    const report = buildFixtureReport();
    expect(report.chapters.map((chapter) => chapter.categoryId)).toEqual([
      'cat-a',
      'cat-b',
      'cat-empty',
    ]);
    expect(report.chapters.map((chapter) => chapter.number)).toEqual([1, 2, 3]);
    expect(report.chapters.map((chapter) => chapter.title)).toEqual(['巫女服', '拔刀', '空章节']);
    expect(report.chapters.map((chapter) => chapter.kindLabel)).toEqual([
      '服装套',
      '动作条目',
      '服装套',
    ]);
    expect(report.chapters.some((chapter) => chapter.categoryId === 'cat-disabled')).toBe(false);
  });

  it('节 = 容器按 order；没有所属类别的容器不成为节，未归类容器计数不含停用类别', () => {
    const report = buildFixtureReport();
    const first = report.chapters[0];
    expect(first.sections.map((section) => section.containerId)).toEqual(['con-a1', 'con-a2']);
    expect(first.sections.map((section) => section.number)).toEqual(['1.1', '1.2']);
    expect(first.sections[0].title).toBe('上衣层');
    expect(first.sections[0].note).toBe('从正面上半身截取。\n第二行');
    expect(report.chapters[1].sections.map((section) => section.containerId)).toEqual([
      'con-b1',
      'con-b2',
    ]);
    expect(report.chapters[1].sections[0].isEmpty).toBe(true);
    expect(report.chapters[2].sections).toEqual([]);
    // con-none + con-ghost-cat；停用类别的 con-disabled 不算未归类。
    expect(report.unassignedContainerCount).toBe(2);
    expect(unassignedContainerText(report.unassignedContainerCount)).toBe(
      '另有 2 个容器未归类别，未纳入报告',
    );
  });

  it('章末：未勾项按清单顺序列出，全勾完 / 空清单显示已拆完', () => {
    const report = buildFixtureReport();
    const first = report.chapters[0];
    expect(first.progress).toEqual({ checked: 1, total: 3, percent: 33 });
    expect(first.uncheckedItemNames).toEqual(['结构线与接缝', '出处与考据']);
    expect(first.done).toBe(false);
    expect(chapterChecklistText(first)).toBe('未拆完 —— 结构线与接缝、出处与考据');
    expect(report.chapters[1].done).toBe(true);
    expect(chapterChecklistText(report.chapters[1])).toBe('已拆完');
    expect(report.chapters[2].done).toBe(true);
  });

  it('容器关联的元素已删除：跳过，不报错', () => {
    const report = buildFixtureReport();
    const section = report.chapters[0].sections[0];
    expect(section.images.map((image) => image.elementId)).toEqual([
      'img-a',
      'img-b',
      'img-c',
    ]);
    expect(section.texts.map((text) => text.elementId)).toEqual(['text-1']);
  });
});

describe('buildReport · 节内元素与排序', () => {
  it('图片按画布位置排序并节内编号；A8 行内按 x，重复图每节完整出现', () => {
    const report = buildFixtureReport();
    const firstSection = report.chapters[0].sections[0];
    expect(firstSection.images.map((image) => [image.number, image.elementId])).toEqual([
      [1, 'img-a'],
      [2, 'img-b'],
      [3, 'img-c'],
    ]);
    expect(firstSection.images.map((image) => image.displayName)).toEqual([
      '正面.png',
      '领口 局部.png',
      '背面.png',
    ]);

    // con-a2：img-d y=125 与 img-a y=100 纵向差 25（≤32）视为同一行，按 x 把 img-d 排前。
    const secondSection = report.chapters[0].sections[1];
    expect(secondSection.images.map((image) => [image.number, image.elementId])).toEqual([
      [1, 'img-d'],
      [2, 'img-a'],
    ]);
    expect(secondSection.texts.map((text) => text.elementId)).toEqual(['text-2']);

    // AC2：同一张图（img-a）被第 1 章 1.1 / 1.2 和第 2 章 2.2 同时用到，每节都完整出现。
    const crossChapterSection = report.chapters[1].sections[1];
    expect(crossChapterSection.containerId).toBe('con-b2');
    expect(crossChapterSection.images.map((image) => [image.number, image.elementId])).toEqual([
      [1, 'img-a'],
    ]);
  });

  it('文字保留换行，空白文本不出现', () => {
    const report = buildFixtureReport();
    const section = report.chapters[0].sections[0];
    expect(section.texts).toHaveLength(1);
    expect(section.texts[0].text).toBe('第一行\n# 不是标题');
    expect(section.texts[0].lines).toEqual(['第一行', '# 不是标题']);
  });

  it('箭头按起点 y/x 排序，四种端点文案正确，无标签箭头不出现', () => {
    const report = buildFixtureReport();
    const section = report.chapters[0].sections[0];
    expect(section.arrows.map((arrow) => arrow.elementId)).toEqual([
      'arrow-end',
      'arrow-outside',
      'arrow-both',
      'arrow-nonimage',
      'arrow-none',
      'arrow-start',
      'arrow-ghost',
    ]);
    expect(section.arrows.map((arrow) => arrow.text)).toEqual([
      '（空白）→ 图 2：只绑终点',
      '图 1 → 局部图.png：外部图片',
      '图 1 → 图 2：收窄两指',
      '第一行 → 图 2：非图起点',
      '标注：自由标注',
      '图 1 →（空白）：只绑起点',
      '标注：已删除',
    ]);
    expect(section.arrows.some((arrow) => arrow.elementId === 'arrow-nolabel')).toBe(false);
  });

  it('箭头排序复用 A8 的行口径（比较起点坐标）', () => {
    const arrows: ArrowElement[] = [
      {
        id: 'a',
        type: 'arrow',
        x: 300,
        y: 100,
        width: 0,
        height: 0,
        z: 1,
        start: { x: 300, y: 100 },
        end: { x: 320, y: 100 },
        label: 'a',
        startElementId: null,
        endElementId: null,
      },
      {
        id: 'b',
        type: 'arrow',
        x: 0,
        y: 125,
        width: 0,
        height: 0,
        z: 1,
        start: { x: 0, y: 125 },
        end: { x: 20, y: 125 },
        label: 'b',
        startElementId: null,
        endElementId: null,
      },
      {
        id: 'c',
        type: 'arrow',
        x: 0,
        y: 200,
        width: 0,
        height: 0,
        z: 1,
        start: { x: 0, y: 200 },
        end: { x: 20, y: 200 },
        label: 'c',
        startElementId: null,
        endElementId: null,
      },
    ];
    expect(sortArrowsForReport(arrows).map((arrow) => arrow.id)).toEqual(['b', 'a', 'c']);
  });

  it('绑定图片不在本节用原文件名；原文件名也空则（图片）', () => {
    const image: CanvasElement = {
      id: 'img-empty-name',
      type: 'image',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      z: 1,
      fileName: 'x.png',
      originalName: '   ',
      pixelWidth: 1,
      pixelHeight: 1,
      byteSize: 1,
    };
    const arrow: ArrowElement = {
      id: 'arrow',
      type: 'arrow',
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      z: 1,
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      label: '标签',
      startElementId: image.id,
      endElementId: null,
    };
    const text = formatReportArrow(arrow, new Map(), new Map([[image.id, image]]));
    expect(text).toBe('（图片） →（空白）：标签');
  });
});

describe('buildReport · 涉及词条', () => {
  it('词条卡按 termId 去重、按名称排序，词条卡不单独作为元素条目', () => {
    const report = buildFixtureReport();
    const section = report.chapters[0].sections[0];
    expect(section.terms).toHaveLength(3);
    expect(section.terms.map((term) => term.termId).sort()).toEqual([
      'term-ghost',
      'term-ku',
      'term-tasuki',
    ]);
    const ku = section.terms.find((term) => term.termId === 'term-ku');
    expect(ku?.name).toBe('袴');
    expect(ku?.alias).toBe('hakama');
    expect(ku?.missing).toBe(false);
    const tasuki = section.terms.find((term) => term.termId === 'term-tasuki');
    expect(tasuki?.alias).toBe('tasuki');
    const unknown = section.terms.find((term) => term.termId === 'term-ghost');
    expect(unknown).toMatchObject({ name: UNKNOWN_TERM_NAME, alias: null, missing: true });

    const collator = new Intl.Collator('zh-Hans-CN');
    const names = section.terms.map((term) => term.name);
    expect(names.every((name, index) => index === 0 || collator.compare(names[index - 1], name) <= 0)).toBe(
      true,
    );
    expect(section.images).toHaveLength(3);
    expect(section.texts).toHaveLength(1);
  });

  it('英文别名：第一条纯 ASCII 且含 ASCII 字母的别名；没有返回 null', () => {
    expect(pickEnglishAlias(['日本袴', 'hakama'])).toBe('hakama');
    expect(pickEnglishAlias(['襷たすき', 'tasuki'])).toBe('tasuki');
    expect(pickEnglishAlias(['日本袴'])).toBeNull();
    expect(pickEnglishAlias(['123', '456'])).toBeNull();
    expect(pickEnglishAlias([' ', ''])).toBeNull();
    expect(pickEnglishAlias(['A B'])).toBe('A B');
  });
});

describe('buildReport · 品类抬头', () => {
  it('角色：kindId 缺省按 character，头部带「角色」并保留旧统计', () => {
    const report = buildReport({ meta: makeMeta(), doc: makeDoc(), terms: makeTerms() });
    expect(report.header).toMatchObject({
      kindId: 'character',
      kindName: '角色',
      categoryCount: 4,
      outfitCount: 3,
      actionCount: 1,
    });
  });

  it('场景：品类名来自 kindName，章类型标签用品类预设名「场景拆解」', () => {
    const report = buildReport({ meta: makeSceneMeta(), doc: makeSceneDoc(), terms: [] });
    expect(report.header).toMatchObject({
      kindId: 'scene',
      kindName: '场景',
      categoryCount: 1,
      outfitCount: 0,
      actionCount: 0,
    });
    expect(report.chapters[0].kindLabel).toBe('场景拆解');
    expect(report.chapters[0].sections[0].number).toBe('1.1');
    expect(report.chapters[0].sections[0].subsections[0].number).toBe('1.1.1');
  });

  it('自定义品类：kindName 与类别预设名均取配置；配置缺失时回退 id', () => {
    const meta = makeMeta({ id: 'bio-1', kindId: CUSTOM_KIND.id, name: '生物甲' });
    const doc = structuredClone(makeSceneDoc());
    doc.categories[0].kindId = 'main';
    doc.categories[0].name = '个体';
    const withKind = buildReport({ meta, doc, terms: [], kind: CUSTOM_KIND });
    expect(withKind.header).toMatchObject({ kindId: 'kind-bio', kindName: '生物' });
    expect(withKind.chapters[0].kindLabel).toBe('生物拆解');

    const withoutKind = buildReport({ meta, doc, terms: [], kind: null });
    expect(withoutKind.header.kindName).toBe('kind-bio');
    expect(withoutKind.chapters[0].kindLabel).toBe('main');
  });

  it('品类标签回退：旧 kind 仍显示服装套/动作条目', () => {
    expect(categoryKindLabel(null, { kind: 'action', kindId: undefined })).toBe('动作条目');
    expect(categoryKindLabel(null, { kind: 'outfit', kindId: undefined })).toBe('服装套');
    expect(categoryKindLabel(CUSTOM_KIND, { kind: 'outfit', kindId: 'main' })).toBe('生物拆解');
  });
});

describe('buildReport · 容器两级小节', () => {
  function nestedReport() {
    return buildReport({ meta: makeMeta(), doc: makeNestedDoc(), terms: makeTerms() });
  }

  it('章 = 类别，节 = 顶层容器，小节 = 子容器；编号 1.1 / 1.1.1 / 1.1.2', () => {
    const report = nestedReport();
    const chapter = report.chapters[0];
    expect(chapter.sections.map((section) => [section.number, section.title])).toEqual([
      ['1.1', '上衣'],
      ['1.2', '分组'],
      ['1.3', '腰部'],
    ]);
    expect(chapter.sections[0].subsections.map((sub) => [sub.number, sub.title])).toEqual([
      ['1.1.1', '领口'],
      ['1.1.2', '袖口'],
    ]);
    expect(chapter.sections[1].subsections.map((sub) => [sub.number, sub.title])).toEqual([
      ['1.2.1', '分组子项'],
    ]);
    expect(chapter.sections[2].subsections).toEqual([]);
  });

  it('父节顺序：父备注 → 父直属元素 → 子小节；子元素不并入父节', () => {
    const parent = nestedReport().chapters[0].sections[0];
    expect(parent.note).toBe('父备注第一行\n第二行');
    expect(parent.images.map((image) => [image.number, image.elementId])).toEqual([
      [1, 'p-img'],
      [2, 'shared-img'],
    ]);
    expect(parent.texts.map((text) => text.elementId)).toEqual(['p-text']);
    expect(parent.arrows.map((arrow) => arrow.text)).toEqual(['图 1 → 父文字：父箭头']);
    expect(parent.terms.map((term) => term.termId)).toEqual(['term-ku']);
    // 子容器自己的元素不能出现在父节（除非手动双挂，见下一条）。
    expect(parent.images.some((image) => image.elementId === 'c1-img')).toBe(false);
    expect(parent.texts.some((text) => text.elementId === 'c1-text')).toBe(false);
  });

  it('同一元素手动同时挂父+子：父节与子小节各出现一次，各自图号独立', () => {
    const parent = nestedReport().chapters[0].sections[0];
    const child = parent.subsections[0];
    expect(parent.images.map((image) => image.elementId)).toEqual(['p-img', 'shared-img']);
    expect(parent.images.find((image) => image.elementId === 'shared-img')?.number).toBe(2);
    expect(child.images.map((image) => [image.number, image.elementId])).toEqual([
      [1, 'c1-img'],
      [2, 'shared-img'],
    ]);
    expect(child.note).toBe('领口备注');
    expect(child.texts.map((text) => text.elementId)).toEqual(['c1-text']);
    expect(child.arrows.map((arrow) => arrow.text)).toEqual(['图 1 → 子文字：子箭头']);
    expect(child.terms.map((term) => term.termId)).toEqual(['term-tasuki']);
    expect(child.isEmpty).toBe(false);
  });

  it('空子节为空；只有子小节的父节不算空；父无直属内容仍显示标题/备注', () => {
    const chapter = nestedReport().chapters[0];
    const parent = chapter.sections[0];
    const emptyChild = parent.subsections[1];
    expect(emptyChild.title).toBe('袖口');
    expect(emptyChild.isEmpty).toBe(true);

    const group = chapter.sections[1];
    expect(group.note).toBe('只有子小节');
    expect(group.images).toEqual([]);
    expect(group.texts).toEqual([]);
    expect(group.terms).toEqual([]);
    expect(group.subsections).toHaveLength(1);
    expect(group.isEmpty).toBe(false);
  });

  it('停用类别里的父子都不出现；未归类/孤儿父子都计入提示、不进报告', () => {
    const doc = makeNestedDoc();
    const report = buildReport({ meta: makeMeta(), doc, terms: makeTerms() });
    expect(report.chapters.map((chapter) => chapter.title)).toEqual(['上衣']);
    expect(report.unassignedContainerCount).toBe(4);
    expect(unassignedContainerText(report.unassignedContainerCount)).toBe(
      '另有 4 个容器未归类别，未纳入报告',
    );
    // 父子都算关联，nested fixture 里没有未归档元素。
    expect(unarchivedElements(doc)).toHaveLength(0);
    expect(report.unarchived).toBeNull();
  });
});

describe('buildReport · 未归档', () => {
  it('未归档元素只含没有任何容器关联的元素，数量与 domain 同源；按类型统计并列图片原名', () => {
    const doc = makeDoc();
    const report = buildReport({ meta: makeMeta(), doc, terms: makeTerms() });
    expect(report.unarchived).not.toBeNull();
    expect(report.unarchived?.count).toBe(unarchivedElements(doc).length);
    expect(report.unarchived?.count).toBe(4);
    expect(report.unarchived?.counts).toEqual({
      image: 1,
      text: 1,
      arrow: 1,
      termCard: 1,
    });
    expect(report.unarchived?.imageNames).toEqual(['游离.png']);
    expect(unarchivedCountText(report.unarchived!.counts)).toBe(
      '图片 1 张 / 文字 1 段 / 箭头 1 个 / 词条卡 1 张',
    );
  });

  it('没有未归档元素时整章不出现；完全空角色是空报告', () => {
    const doc = makeEmptyDoc();
    const report = buildReport({ meta: makeMeta(), doc, terms: [] });
    expect(report.unarchived).toBeNull();
    expect(report.chapters).toEqual([]);
    expect(report.isEmpty).toBe(true);
    expect(report.header.outfitCount).toBe(0);
    expect(report.header.imageCount).toBe(0);
    expect(report.unassignedContainerCount).toBe(0);
    expect(unassignedContainerText(0)).toBeNull();
  });
});

describe('buildReport · 抬头与性能', () => {
  it('抬头统计含全部类别（停用也计数），图片按画布图片元素数', () => {
    const report = buildFixtureReport();
    expect(report.header).toMatchObject({
      name: '巫女',
      source: '雾岛物语',
      tags: ['神社', '战斗'],
      summary: '测试用角色',
      outfitCount: 3,
      actionCount: 1,
      imageCount: 6,
    });
    expect(report.isEmpty).toBe(false);
  });

  it('500 个元素 / 100 个容器的报告计算 < 1 秒（AC10）', () => {
    const doc = makeLargeDoc();
    expect(doc.elements).toHaveLength(500);
    expect(doc.containers).toHaveLength(100);
    const startedAt = performance.now();
    const report = buildReport({ meta: makeMeta(), doc, terms: [] });
    const elapsed = performance.now() - startedAt;
    console.info(`[P5] 500 元素 / 100 容器报告计算耗时：${elapsed.toFixed(1)}ms`);
    expect(report.chapters).toHaveLength(10);
    expect(report.chapters[0].sections).toHaveLength(10);
    expect(elapsed).toBeLessThan(1000);
  });
});

import { describe, expect, it } from 'vitest';

import {
  buildExportImageName,
  buildReportAssets,
  buildReportFileName,
  buildReportMarkdown,
  escapeMarkdownDestination,
  escapeMarkdownText,
  formatReportDateCompact,
  formatReportDateTime,
} from './reportMarkdown';
import { UNKNOWN_TERM_NAME, buildReport } from './reportModel';
import { LEGACY_MARKDOWN } from './reportLegacyGolden';
import {
  makeDoc,
  makeEmptyDoc,
  makeMeta,
  makeNestedDoc,
  makeSceneDoc,
  makeSceneMeta,
  makeTerms,
} from './reportTestFixtures';

const GENERATED_AT = new Date(2026, 10, 25, 1, 30);
const DATA_VERSION = 7;

function fixtureReport() {
  return buildReport({ meta: makeMeta(), doc: makeDoc(), terms: makeTerms() });
}

function fixtureMarkdown(overrides: Partial<Parameters<typeof buildReportMarkdown>[0]> = {}) {
  return buildReportMarkdown({
    report: fixtureReport(),
    generatedAt: GENERATED_AT,
    dataVersion: DATA_VERSION,
    ...overrides,
  });
}

describe('资源映射', () => {
  it('按首次出现顺序编号、同一入库文件只导一份、空格换 -', () => {
    const plan = buildReportAssets(fixtureReport());
    expect(plan.assets.map((asset) => asset.exportName)).toEqual([
      '1-正面.png',
      '2-领口-局部.png',
      '3-背面.png',
      '4-局部图.png',
    ]);
    expect(plan.byFileName.get('front-aaa.png')?.relativePath).toBe('assets/1-正面.png');
    expect(plan.byFileName.get('detail-bbb.png')?.relativePath).toBe('assets/2-领口-局部.png');
    expect(plan.byFileName.get('detail-ddd.png')?.relativePath).toBe('assets/4-局部图.png');
  });

  it('导出名清洗：非法字符、原文件扩展名与入库扩展名不一致、无扩展名回落', () => {
    expect(buildExportImageName(1, 'a.png', '图(1).png')).toBe('1-图(1).png');
    expect(buildExportImageName(2, 'b.jpg', 'a b.JPG')).toBe('2-a-b.jpg');
    expect(buildExportImageName(3, 'c.webp', '')).toBe('3-图片.webp');
    expect(buildExportImageName(4, 'd.png', '名字很长'.repeat(20))).toHaveLength(
      String(4).length + 1 + 40 + '.png'.length,
    );
  });

  it('Markdown 链接目标只编码会破坏链接的字符，中文保持可读', () => {
    expect(escapeMarkdownDestination('assets/1-图(1).png')).toBe('assets/1-图%281%29.png');
    expect(escapeMarkdownDestination('assets/1-正面.png')).toBe('assets/1-正面.png');
  });
});

describe('文件名与时间', () => {
  it('报告文件名为 报告-<清洗角色名>-<YYYYMMDD>.md', () => {
    expect(buildReportFileName('巫女/试验:*?', new Date(2026, 10, 25))).toBe(
      '报告-巫女 试验-20261125.md',
    );
    expect(buildReportFileName('', new Date(2026, 10, 25))).toBe('报告-未命名-20261125.md');
  });

  it('生成时间是本地 YYYY-MM-DD HH:mm，文件名日期是 YYYYMMDD', () => {
    expect(formatReportDateTime(new Date(2026, 0, 2, 3, 4))).toBe('2026-01-02 03:04');
    expect(formatReportDateCompact(new Date(2026, 10, 25))).toBe('20261125');
  });
});

describe('Markdown 转义', () => {
  it('行内格式字符被转义，正常中文原样保留', () => {
    expect(escapeMarkdownText('**粗体** _斜_ [链接](x) <b> &amp;')).toBe(
      '\\*\\*粗体\\*\\* \\_斜\\_ \\[链接\\](x) \\<b\\> \\&amp;',
    );
    expect(escapeMarkdownText('袴、襷 · 领口收窄两指')).toBe('袴、襷 · 领口收窄两指');
  });

  it('行首标题 / 引用 / 列表 / 分隔线 / setext 被转义', () => {
    expect(escapeMarkdownText('# 标题')).toBe('\\# 标题');
    expect(escapeMarkdownText('> 引用')).toBe('\\> 引用');
    expect(escapeMarkdownText('- 列表')).toBe('\\- 列表');
    expect(escapeMarkdownText('1. 列表')).toBe('1\\. 列表');
    expect(escapeMarkdownText('---')).toBe('\\---');
    expect(escapeMarkdownText('===')).toBe('\\===');
  });

  it('多行文本逐行转义，换行保留', () => {
    expect(escapeMarkdownText('第一行\n# 第二行')).toBe('第一行\n\\# 第二行');
  });
});

describe('buildReportMarkdown · 正文结构', () => {
  it('抬头：角色名 · 结构报告、品类/出处/标签/一句话、统计行', () => {
    const markdown = fixtureMarkdown();
    expect(markdown.startsWith('# 巫女 · 结构报告\n')).toBe(true);
    expect(markdown).toContain('- 品类：角色');
    expect(markdown).toContain('- 出处：雾岛物语');
    expect(markdown).toContain('- 标签：神社 / 战斗');
    expect(markdown).toContain('- 一句话：测试用角色');
    expect(markdown).toContain('服装 3 套 · 动作 1 个 / 图片 6 张');
  });

  it('AC1：旧 fixture（无 parentId）全文只多品类行 / dataVersion，正文逐字不变', () => {
    const markdown = fixtureMarkdown({ dataVersion: 3 });
    const normalized = markdown
      .replace('- 品类：角色\n', '')
      .replace('数据版本：3', '数据版本：1');
    expect(normalized).toBe(LEGACY_MARKDOWN);
    const body = (text: string): string =>
      text.slice(text.indexOf('## 第 1 章'), text.indexOf('\n---\n'));
    expect(body(markdown)).toBe(body(LEGACY_MARKDOWN));
  });

  it('两级小节：父备注/直属元素在子前，子标题 ####，编号 1.1.1 / 1.1.2', () => {
    const report = buildReport({
      meta: makeMeta(),
      doc: makeNestedDoc(),
      terms: makeTerms(),
    });
    const markdown = buildReportMarkdown({
      report,
      generatedAt: GENERATED_AT,
      dataVersion: 3,
    });
    expect(markdown).toContain('## 第 1 章 上衣（服装套）｜拆解 1/2');
    expect(markdown).toContain('### 1.1 上衣');
    expect(markdown).toContain('### 1.2 分组');
    expect(markdown).toContain('### 1.3 腰部');
    expect(markdown).toContain('#### 1.1.1 领口');
    expect(markdown).toContain('#### 1.1.2 袖口');
    expect(markdown).toContain('#### 1.2.1 分组子项');

    const parentNote = markdown.indexOf('> 父备注第一行');
    const parentImage = markdown.indexOf('![图 1 · 父图.png]');
    const sharedInParent = markdown.indexOf('![图 2 · 共享图.png]');
    const childHeading = markdown.indexOf('#### 1.1.1 领口');
    const childNote = markdown.indexOf('> 领口备注');
    const childImage = markdown.indexOf('![图 1 · 领口图.png]');
    expect(parentNote).toBeGreaterThanOrEqual(0);
    expect(parentNote).toBeLessThan(parentImage);
    expect(parentImage).toBeLessThan(sharedInParent);
    expect(sharedInParent).toBeLessThan(childHeading);
    expect(childHeading).toBeLessThan(childNote);
    expect(childNote).toBeLessThan(childImage);
    expect(markdown).toContain('**涉及词条**：袴（hakama）');
    expect(markdown).toContain('**涉及词条**：襷（tasuki）');

    expect(markdown).toContain('（本小节还没有内容）');
    expect(markdown).not.toContain('（本节还没有内容）');
    expect(markdown).not.toContain('停用类别');
    expect(markdown).toContain('> 另有 4 个容器未归类别，未纳入报告');
  });

  it('两级小节的资源按父直属 → 子小节顺序编号，双挂图只导一份', () => {
    const report = buildReport({ meta: makeMeta(), doc: makeNestedDoc(), terms: makeTerms() });
    const plan = buildReportAssets(report);
    expect(plan.assets.map((asset) => asset.exportName)).toEqual([
      '1-父图.png',
      '2-共享图.png',
      '3-领口图.png',
      '4-分组图.png',
      '5-腰部图.png',
    ]);
    expect(plan.byFileName.get('shared-bbb.png')?.relativePath).toBe('assets/2-共享图.png');
  });

  it('场景抬头：品类：场景 + 类别数统计；章类型用品类预设名', () => {
    const report = buildReport({ meta: makeSceneMeta(), doc: makeSceneDoc(), terms: [] });
    const markdown = buildReportMarkdown({
      report,
      generatedAt: GENERATED_AT,
      dataVersion: 3,
    });
    expect(markdown).toContain('- 品类：场景');
    expect(markdown).toContain('类别 1 个 / 图片 2 张');
    expect(markdown).not.toContain('服装 0 套');
    expect(markdown).toContain('## 第 1 章 正殿（场景拆解）｜拆解 1/2');
    expect(markdown).toContain('#### 1.1.1 正门');
    expect(markdown).toContain('![图 1 · 正门.png]');
  });

  it('自定义品类抬头：品类显示配置名，统计走类别数', () => {
    const kind = {
      id: 'kind-bio',
      name: '生物',
      structure: 'loose' as const,
      builtIn: false,
      categoryPresets: [{ id: 'main', name: '生物拆解', checklist: ['结构'] }],
      termKinds: [],
      aiPrompt: '',
      promptVersion: 1,
    };
    const meta = makeMeta({ id: 'bio-1', kindId: 'kind-bio', name: '生物甲' });
    const doc = structuredClone(makeSceneDoc());
    doc.categories[0].kindId = 'main';
    doc.categories[0].name = '个体';
    doc.containers = [];
    doc.elements = [];
    const report = buildReport({ meta, doc, terms: [], kind });
    const markdown = buildReportMarkdown({
      report,
      generatedAt: GENERATED_AT,
      dataVersion: 3,
    });
    expect(markdown).toContain('- 品类：生物');
    expect(markdown).toContain('类别 1 个 / 图片 0 张');
    expect(markdown).toContain('## 第 1 章 个体（生物拆解）｜拆解 1/2');
  });

  it('章标题带类型与进度，节标题 1.1，停用类别不出现', () => {
    const markdown = fixtureMarkdown();
    expect(markdown).toContain('## 第 1 章 巫女服（服装套）｜拆解 1/3');
    expect(markdown).toContain('## 第 2 章 拔刀（动作条目）｜拆解 0/0');
    expect(markdown).toContain('## 第 3 章 空章节（服装套）｜拆解 1/1');
    expect(markdown).toContain('### 1.1 上衣层');
    expect(markdown).toContain('### 1.2 腰部');
    expect(markdown).toContain('### 2.1 起手');
    expect(markdown).toContain('### 2.2 复用图');
    expect(markdown).not.toContain('战斗服');
    expect(markdown).toContain('（本章还没有容器）');
  });

  it('容器备注排最前，图片用 assets/ 相对路径，重复图多处引用同一路径', () => {
    const markdown = fixtureMarkdown();
    expect(markdown).toContain('> 从正面上半身截取。\n> 第二行');
    expect(markdown).toContain('![图 1 · 正面.png](assets/1-正面.png)');
    expect(markdown).toContain('![图 2 · 领口 局部.png](assets/2-领口-局部.png)');
    expect(markdown).toContain('![图 1 · 局部图.png](assets/4-局部图.png)');
    // AC2：同一张图在 1.1、1.2、2.2 都完整出现，引用同一路径；资源只导一份。
    expect(markdown.match(/\]\(assets\/1-正面\.png\)/g)).toHaveLength(3);
    expect(markdown).toContain('![图 2 · 正面.png](assets/1-正面.png)');
    expect(markdown).toContain('### 2.2 复用图\n\n**图片**\n\n- 图 1 · 正面.png');
  });

  it('文字保留换行并转义，标注四态、涉及词条带英文别名', () => {
    const markdown = fixtureMarkdown();
    expect(markdown).toContain('- 第一行  \n  \\# 不是标题');
    expect(markdown).toContain('- （空白）→ 图 2：只绑终点');
    expect(markdown).toContain('- 图 1 → 图 2：收窄两指');
    expect(markdown).toContain('- 图 1 →（空白）：只绑起点');
    expect(markdown).toContain('- 标注：自由标注');
    expect(markdown).toContain('**涉及词条**：');
    expect(markdown).toContain('袴（hakama）');
    expect(markdown).toContain('襷（tasuki）');
    expect(markdown).toContain(UNKNOWN_TERM_NAME);
  });

  it('章末未拆完 / 已拆完；未归档统计与未归类提示；页脚生成时间与数据版本', () => {
    const markdown = fixtureMarkdown();
    expect(markdown).toContain('**未拆完** —— 结构线与接缝、出处与考据');
    expect(markdown.match(/\*\*已拆完\*\*/g)).toHaveLength(2);
    expect(markdown).toContain('## 未归档');
    expect(markdown).toContain('没有关联任何容器的元素，共 4 个。');
    expect(markdown).toContain('图片 1 张 / 文字 1 段 / 箭头 1 个 / 词条卡 1 张');
    expect(markdown).toContain('图片原文件名：游离.png');
    expect(markdown).toContain('> 另有 2 个容器未归类别，未纳入报告');
    expect(markdown).toContain('生成时间：2026-11-25 01:30');
    expect(markdown).toContain('数据版本：7');
    expect(markdown.endsWith('\n')).toBe(true);
  });

  it('缺图留占位且不中断，其他图片照常导出', () => {
    const markdown = fixtureMarkdown({ missingFileNames: new Set(['front-aaa.png']) });
    expect(markdown).toContain('[图片缺失：正面.png]');
    expect(markdown).not.toContain('assets/1-正面.png');
    expect(markdown).toContain('![图 2 · 领口 局部.png](assets/2-领口-局部.png)');
  });

  it('不显示英文别名时可关闭括号别名', () => {
    const markdown = fixtureMarkdown({ includeEnglishAliases: false });
    expect(markdown).not.toContain('（hakama）');
    expect(markdown).toContain('袴');
  });

  it('没有类别时输出空状态提示，不输出章标题', () => {
    const report = buildReport({ meta: makeMeta(), doc: makeEmptyDoc(), terms: [] });
    const markdown = buildReportMarkdown({
      report,
      generatedAt: GENERATED_AT,
      dataVersion: DATA_VERSION,
    });
    expect(markdown).toContain('还没有类别。去划分里建一个，报告会自动出现');
    expect(markdown).toContain('服装 0 套 · 动作 0 个 / 图片 0 张');
    expect(markdown).not.toContain('## 第');
    expect(markdown).not.toContain('## 未归档');
  });

  it('同一输入重复生成完全一致（复制与导出共用正文）', () => {
    const report = fixtureReport();
    const plan = buildReportAssets(report);
    const first = buildReportMarkdown({
      report,
      generatedAt: GENERATED_AT,
      dataVersion: DATA_VERSION,
      assets: plan,
    });
    const second = buildReportMarkdown({
      report,
      generatedAt: GENERATED_AT,
      dataVersion: DATA_VERSION,
      assets: plan,
    });
    expect(first).toBe(second);
    expect(first).toBe(fixtureMarkdown());
  });
});

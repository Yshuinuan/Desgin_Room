import { describe, expect, it } from 'vitest';

import { AI_DEFAULTS } from '../../../shared/ai';
import {
  aiFormFromSettings,
  formAfterSave,
  parseMaxTokens,
  toSettingsUpdate,
  validateAiForm,
  type AiFormValues,
} from './settingsModel';

function form(overrides: Partial<AiFormValues> = {}): AiFormValues {
  return { ...aiFormFromSettings(undefined), ...overrides };
}

describe('默认值与加载回填（R4、R5）', () => {
  it('没有设置时全部按 AI_DEFAULTS 显示，key 从空开始', () => {
    expect(aiFormFromSettings()).toEqual({
      enabled: AI_DEFAULTS.enabled,
      baseUrl: AI_DEFAULTS.baseUrl,
      model: AI_DEFAULTS.model,
      maxTokens: String(AI_DEFAULTS.maxTokens),
      sendProviderExtras: AI_DEFAULTS.sendProviderExtras,
      markAiInReport: AI_DEFAULTS.markAiInReport,
      hasKey: false,
      apiKey: '',
      clearKey: false,
    });
  });

  it('设置缺字段时逐项回退默认值（旧数据 / 半份设置不崩）', () => {
    const values = aiFormFromSettings({
      enabled: true,
      baseUrl: ' https://example.test ',
      model: ' demo-model ',
      maxTokens: 2048,
      hasKey: true,
    });
    expect(values).toEqual({
      enabled: true,
      baseUrl: 'https://example.test',
      model: 'demo-model',
      maxTokens: '2048',
      sendProviderExtras: AI_DEFAULTS.sendProviderExtras,
      markAiInReport: AI_DEFAULTS.markAiInReport,
      hasKey: true,
      apiKey: '',
      clearKey: false,
    });
  });

  it('类型不对的字段按默认值显示，不抛错', () => {
    const broken = {
      enabled: 'yes',
      baseUrl: '',
      model: 42,
      maxTokens: 0,
      sendProviderExtras: 'no',
      markAiInReport: null,
      hasKey: 1,
    } as unknown as Parameters<typeof aiFormFromSettings>[0];
    const values = aiFormFromSettings(broken);
    expect(values.enabled).toBe(AI_DEFAULTS.enabled);
    expect(values.baseUrl).toBe(AI_DEFAULTS.baseUrl);
    expect(values.model).toBe(AI_DEFAULTS.model);
    expect(values.maxTokens).toBe(String(AI_DEFAULTS.maxTokens));
    expect(values.sendProviderExtras).toBe(AI_DEFAULTS.sendProviderExtras);
    expect(values.markAiInReport).toBe(AI_DEFAULTS.markAiInReport);
    expect(values.hasKey).toBe(false);
  });

  it('越界 maxTokens 回退默认（0 / 负数 / 小数 / 非安全整数）', () => {
    for (const value of [0, -10, 12.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(aiFormFromSettings({ maxTokens: value }).maxTokens).toBe(
        String(AI_DEFAULTS.maxTokens),
      );
    }
  });
});

describe('maxTokens 解析（R5）', () => {
  it('合法整数（含首尾空格）按输入保存', () => {
    expect(parseMaxTokens('2048')).toBe(2048);
    expect(parseMaxTokens(' 512 ')).toBe(512);
    expect(parseMaxTokens('1')).toBe(1);
  });

  it('空串 / 非数字 / 小数 / 小于 1 / 超安全整数回退默认 1024', () => {
    expect(parseMaxTokens('')).toBe(AI_DEFAULTS.maxTokens);
    expect(parseMaxTokens('   ')).toBe(AI_DEFAULTS.maxTokens);
    expect(parseMaxTokens('abc')).toBe(AI_DEFAULTS.maxTokens);
    expect(parseMaxTokens('12abc')).toBe(AI_DEFAULTS.maxTokens);
    expect(parseMaxTokens('3.5')).toBe(AI_DEFAULTS.maxTokens);
    expect(parseMaxTokens('0')).toBe(AI_DEFAULTS.maxTokens);
    expect(parseMaxTokens('-1')).toBe(AI_DEFAULTS.maxTokens);
    expect(parseMaxTokens(String(Number.MAX_SAFE_INTEGER + 1))).toBe(AI_DEFAULTS.maxTokens);
  });
});

describe('保存入参：字段白名单与 key 合并（R3、R5）', () => {
  it('只构造 SettingsUpdate 的 6 个可写字段，不带 hasKey / 其它 AI 字段', () => {
    const update = toSettingsUpdate(form({ hasKey: true }));
    expect(Object.keys(update).sort()).toEqual([
      'baseUrl',
      'enabled',
      'markAiInReport',
      'maxTokens',
      'model',
      'sendProviderExtras',
    ]);
    expect('hasKey' in update).toBe(false);
    expect('thinkingDisabled' in update).toBe(false);
    expect('promptVersion' in update).toBe(false);
    expect('apiKey' in update).toBe(false);
    expect('clearKey' in update).toBe(false);
  });

  it('key 留空不覆盖：不带 apiKey', () => {
    const update = toSettingsUpdate(form({ apiKey: '', hasKey: true }));
    expect('apiKey' in update).toBe(false);
    expect('clearKey' in update).toBe(false);
  });

  it('key 只有空白等同于留空', () => {
    const update = toSettingsUpdate(form({ apiKey: '   ' }));
    expect('apiKey' in update).toBe(false);
  });

  it('填写 key 时 trim 后更新', () => {
    const update = toSettingsUpdate(form({ apiKey: '  fixture-key-for-ui  ' }));
    expect(update.apiKey).toBe('fixture-key-for-ui');
    expect('clearKey' in update).toBe(false);
  });

  it('clearKey 优先：与新 key 同时存在时只传 clearKey', () => {
    const update = toSettingsUpdate(
      form({ apiKey: 'fixture-key-for-ui', clearKey: true, hasKey: true }),
    );
    expect(update.clearKey).toBe(true);
    expect('apiKey' in update).toBe(false);
  });

  it('服务地址 / 模型去首尾空格，maxTokens 非法值回退默认', () => {
    const update = toSettingsUpdate(
      form({
        baseUrl: '  https://api.example.test/  ',
        model: '  deepseek-flash  ',
        maxTokens: 'oops',
      }),
    );
    expect(update.baseUrl).toBe('https://api.example.test/');
    expect(update.model).toBe('deepseek-flash');
    expect(update.maxTokens).toBe(AI_DEFAULTS.maxTokens);
  });

  it('布尔开关原样传递', () => {
    const update = toSettingsUpdate(
      form({ enabled: true, sendProviderExtras: false, markAiInReport: false }),
    );
    expect(update.enabled).toBe(true);
    expect(update.sendProviderExtras).toBe(false);
    expect(update.markAiInReport).toBe(false);
  });
});

describe('必填校验（R4）', () => {
  it('服务地址 / 模型为空时给可读提示，不发 IPC', () => {
    expect(validateAiForm(form({ baseUrl: '   ' }))).toEqual({
      ok: false,
      message: '请填写服务地址',
    });
    expect(validateAiForm(form({ baseUrl: 'https://x.test', model: '  ' }))).toEqual({
      ok: false,
      message: '请填写模型',
    });
    expect(validateAiForm(form({ baseUrl: 'https://x.test', model: 'm' }))).toEqual({ ok: true });
  });
});

describe('保存成功回填（R3）', () => {
  it('key 输入清空、clearKey 复位、hasKey 用返回值', () => {
    const saved = formAfterSave({
      ...AI_DEFAULTS,
      baseUrl: 'https://saved.test',
      enabled: true,
      hasKey: true,
    });
    expect(saved.apiKey).toBe('');
    expect(saved.clearKey).toBe(false);
    expect(saved.hasKey).toBe(true);
    expect(saved.baseUrl).toBe('https://saved.test');
    expect(saved.enabled).toBe(true);
  });
});

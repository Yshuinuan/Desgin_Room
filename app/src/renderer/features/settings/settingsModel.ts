/**
 * 设置页纯逻辑（P4b R3–R5）：AI 表单 ↔ IPC `SettingsUpdate`。
 *
 * 约束：
 * - 不读盘、不依赖 React；页面与单测共用同一份实现；
 * - 只把 `SettingsUpdate` 允许的 6 个可写字段 + `apiKey` / `clearKey` 交给主进程，
 *   `hasKey` 只是 `settings.get()` 的只读展示字段，绝不回传；
 * - 缺字段 / 坏类型按 `AI_DEFAULTS` 显示；`maxTokens` 非法值回退默认（R4）。
 */

import { AI_DEFAULTS, type AiSettings, type SettingsUpdate } from '../../../shared/ai';

/** settings.get() 返回的 ai 字段（可能因旧数据缺字段，页面按默认值补齐）。 */
export type AiSettingsInput = Partial<AiSettings & { hasKey: boolean }>;

export interface AiFormValues {
  enabled: boolean;
  baseUrl: string;
  model: string;
  /** 用字符串承接输入，允许用户暂时输入空串 / 非法值；保存时回退默认。 */
  maxTokens: string;
  sendProviderExtras: boolean;
  markAiInReport: boolean;
  /** 只读展示：服务端是否已保存 key；不参与保存（不传给 IPC）。 */
  hasKey: boolean;
  /** 本次新输入的 key；保存成功后由页面清空。 */
  apiKey: string;
  /** 勾选后清除已保存的 key；优先于 apiKey。 */
  clearKey: boolean;
}

export type AiFormField = keyof Omit<AiFormValues, 'hasKey'>;

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

function asMaxTokens(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
    ? value
    : AI_DEFAULTS.maxTokens;
}

/**
 * `settings.get()` 的 ai → 表单值；缺字段按默认值，`apiKey` 永远从空开始（不回显）。
 */
export function aiFormFromSettings(ai?: AiSettingsInput | null): AiFormValues {
  const source = ai ?? {};
  return {
    enabled: asBoolean(source.enabled, AI_DEFAULTS.enabled),
    baseUrl: asText(source.baseUrl, AI_DEFAULTS.baseUrl),
    model: asText(source.model, AI_DEFAULTS.model),
    maxTokens: String(asMaxTokens(source.maxTokens)),
    sendProviderExtras: asBoolean(source.sendProviderExtras, AI_DEFAULTS.sendProviderExtras),
    markAiInReport: asBoolean(source.markAiInReport, AI_DEFAULTS.markAiInReport),
    hasKey: asBoolean(source.hasKey, false),
    apiKey: '',
    clearKey: false,
  };
}

/**
 * maxTokens 解析（R5）：空串、非数字、非整数、< 1、超出安全整数都回退 AI_DEFAULTS.maxTokens；
 * 不设自定义上限，主进程只要求 >= 1 的安全整数。
 */
export function parseMaxTokens(input: string): number {
  const text = typeof input === 'string' ? input.trim() : '';
  if (text === '') return AI_DEFAULTS.maxTokens;
  const value = Number(text);
  if (!Number.isFinite(value) || !Number.isSafeInteger(value) || value < 1) {
    return AI_DEFAULTS.maxTokens;
  }
  return value;
}

export type AiFormValidation = { ok: true } | { ok: false; message: string };

/** 本地只校验必填；URL 协议 / 格式交给主进程 `serviceUrl` 复核（R4）。 */
export function validateAiForm(values: AiFormValues): AiFormValidation {
  if (!values.baseUrl.trim()) return { ok: false, message: '请填写服务地址' };
  if (!values.model.trim()) return { ok: false, message: '请填写模型' };
  return { ok: true };
}

/**
 * 表单 → `window.qws.settings.save` 入参（R3、R5）：
 * - key 留空不带 `apiKey`（保留旧 key）；填写后 trim 再更新；
 * - `clearKey` 勾选时优先，只传 `clearKey`，不再传 `apiKey`；
 * - 只构造 SettingsUpdate 的字段，`hasKey` 与其它 AI 内部字段一律不传。
 */
export function toSettingsUpdate(values: AiFormValues): SettingsUpdate {
  const update: SettingsUpdate = {
    enabled: values.enabled,
    baseUrl: values.baseUrl.trim(),
    model: values.model.trim(),
    maxTokens: parseMaxTokens(values.maxTokens),
    sendProviderExtras: values.sendProviderExtras,
    markAiInReport: values.markAiInReport,
  };
  if (values.clearKey) {
    update.clearKey = true;
  } else {
    const apiKey = values.apiKey.trim();
    if (apiKey) update.apiKey = apiKey;
  }
  return update;
}

/** 保存成功后以返回的 AppSettings.ai 回填：key 输入清空、clearKey 复位、hasKey 更新。 */
export function formAfterSave(ai: AiSettingsInput): AiFormValues {
  return aiFormFromSettings(ai);
}

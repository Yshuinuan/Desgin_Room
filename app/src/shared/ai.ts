import type { TermKind } from './types';

export const AI_DEFAULTS = {
  enabled: false,
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  maxTokens: 1024,
  thinkingDisabled: true,
  imageDetail: 'original',
  sendProviderExtras: true,
  promptVersion: 1,
  maxImageEdge: 2048,
  timeoutMs: 60000,
  maxLabels: 30,
  markAiInReport: true,
};
export type AiSettings = typeof AI_DEFAULTS;
export type SettingsUpdate = Pick<
  AiSettings,
  'enabled' | 'baseUrl' | 'model' | 'sendProviderExtras' | 'markAiInReport' | 'maxTokens'
> & { apiKey?: string; clearKey?: boolean };
export interface Label {
  name: string;
  type: TermKind;
  bbox: [number, number, number, number];
  note: string;
  confidence: number;
}
export interface Recognition {
  previewUrl: string;
  /** 本次识别使用的品类 id；旧缓存/旧渲染层可忽略。 */
  kindId?: string;
  model: string;
  at: string;
  labels: Label[];
  dropped: number;
  limited: number;
  cached: boolean;
}

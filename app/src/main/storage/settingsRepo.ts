import path from 'node:path';
import { AI_DEFAULTS, type SettingsUpdate } from '../../shared/ai';
import { DATA_VERSION, FILE_SETTINGS, SCHEMA_VERSION } from '../../shared/constants';
import type { AppSettings } from '../../shared/types';
import { readJsonFileIfExists, writeJsonFile } from './atomic';
import { validateSettings } from './validate';

type DiskSettings = Omit<AppSettings, 'ai'> & { ai: typeof AI_DEFAULTS & { apiKey: string } };
function publicSettings(settings: DiskSettings): AppSettings {
  const { apiKey, ...options } = settings.ai;
  return { ...settings, ai: { ...options, hasKey: Boolean(apiKey) } };
}
export function serviceUrl(input: string) {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw Error('请输入有效的服务地址');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error('请输入有效的服务地址');
  return url.href.replace(/\/+$/, '');
}
export class SettingsRepository {
  readonly path: string;
  private writes = Promise.resolve();
  constructor(root: string) {
    this.path = path.join(root, FILE_SETTINGS);
  }
  private async read() {
    let raw;
    try {
      raw = await readJsonFileIfExists(this.path);
    } catch {
      throw Error('设置文件读取失败，请检查 设置.json');
    }
    const base =
      raw === null
        ? {
            dataVersion: DATA_VERSION,
            schemaVersion: SCHEMA_VERSION,
            createdAt: new Date().toISOString(),
          }
        : validateSettings(raw);
    const options = (raw as Partial<DiskSettings> | null)?.ai;
    const ai = { ...AI_DEFAULTS, apiKey: '' };
    for (const key of Object.keys(ai) as (keyof typeof ai)[]) {
      const value = options?.[key];
      if (
        typeof value === typeof ai[key] &&
        (typeof value !== 'number' || (Number.isSafeInteger(value) && value > 0))
      )
        Object.assign(ai, { [key]: value });
    }
    return {
      settings: { ...base, schemaVersion: Math.max(base.schemaVersion, SCHEMA_VERSION), ai },
      migrate: !options || base.schemaVersion < SCHEMA_VERSION,
    };
  }
  async ensure() {
    const { settings, migrate } = await this.read();
    if (migrate) await writeJsonFile(this.path, settings);
    return publicSettings(settings);
  }
  async disk() {
    return (await this.read()).settings;
  }
  async get() {
    return publicSettings(await this.disk());
  }
  save(input: SettingsUpdate) {
    const task = this.writes.then(async () => {
      const settings = await this.disk();
      const { baseUrl, model, enabled, sendProviderExtras, markAiInReport, maxTokens } = input;
      if (
        !model.trim() ||
        !Number.isSafeInteger(maxTokens) ||
        maxTokens < 1 ||
        [enabled, sendProviderExtras, markAiInReport].some((v) => typeof v !== 'boolean')
      )
        throw Error('请检查 AI 设置');
      Object.assign(settings.ai, {
        baseUrl: serviceUrl(baseUrl),
        model: model.trim(),
        enabled,
        sendProviderExtras,
        markAiInReport,
        maxTokens,
      });
      if (input.clearKey) settings.ai.apiKey = '';
      else if (input.apiKey?.trim()) settings.ai.apiKey = input.apiKey.trim();
      await writeJsonFile(this.path, settings);
      return publicSettings(settings);
    });
    this.writes = task.then(
      () => {},
      () => {},
    );
    return task;
  }
}

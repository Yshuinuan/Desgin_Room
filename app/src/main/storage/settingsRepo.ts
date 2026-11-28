import path from 'node:path';
import { AI_DEFAULTS, type SettingsUpdate } from '../../shared/ai';
import {
  DATA_VERSION,
  FILE_SETTINGS,
  KINDS_VERSION,
  SCHEMA_VERSION,
} from '../../shared/constants';
import type { AppSettings, MigrationRecord } from '../../shared/types';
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

  /** 只读当前 schemaVersion；文件不存在返回 null，损坏时抛错。 */
  async schemaVersion(): Promise<number | null> {
    const raw = await readJsonFileIfExists(this.path);
    if (raw === null) return null;
    return validateSettings(raw).schemaVersion;
  }

  private async read() {
    let raw;
    try {
      raw = await readJsonFileIfExists(this.path);
    } catch {
      throw Error('设置文件读取失败，请检查 设置.json');
    }
    const base: Omit<AppSettings, 'ai'> =
      raw === null
        ? {
            dataVersion: DATA_VERSION,
            schemaVersion: SCHEMA_VERSION,
            kindsVersion: KINDS_VERSION,
            createdAt: new Date().toISOString(),
          }
        : validateSettings(raw);
    if (base.schemaVersion > SCHEMA_VERSION) {
      throw Error(
        `数据版本 ${base.schemaVersion} 高于当前支持的 ${SCHEMA_VERSION}，请升级应用，不要用旧版本写入`,
      );
    }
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
    const kindsVersion = base.kindsVersion ?? KINDS_VERSION;
    return {
      settings: {
        ...base,
        dataVersion: DATA_VERSION,
        schemaVersion: SCHEMA_VERSION,
        kindsVersion,
        ai,
      } as DiskSettings,
      migrate:
        raw === null ||
        base.schemaVersion < SCHEMA_VERSION ||
        base.kindsVersion === undefined,
    };
  }

  /** 首次启动 / 升级时补齐设置；迁移记录只在传入时写入。 */
  async ensure(migration?: MigrationRecord) {
    const { settings, migrate } = await this.read();
    const shouldWrite =
      migrate ||
      (migration !== undefined &&
        JSON.stringify(settings.migration ?? null) !== JSON.stringify(migration));
    if (shouldWrite) {
      if (migration) settings.migration = migration;
      settings.kindsVersion = settings.kindsVersion ?? KINDS_VERSION;
      settings.dataVersion = DATA_VERSION;
      await writeJsonFile(this.path, settings);
    }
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

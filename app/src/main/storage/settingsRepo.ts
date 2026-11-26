/** 设置仓库：只放数据版本号等最小字段（R2、R11）。 */

import path from 'node:path';

import { DATA_VERSION, FILE_SETTINGS, SCHEMA_VERSION } from '../../shared/constants';
import type { AppSettings } from '../../shared/types';
import { readJsonFile, readJsonFileIfExists, writeJsonFile } from './atomic';
import { validateSettings } from './validate';

export class SettingsRepository {
  private readonly filePath: string;

  constructor(root: string) {
    this.filePath = path.join(root, FILE_SETTINGS);
  }

  get path(): string {
    return this.filePath;
  }

  /** 首次启动创建；已存在则不覆盖（损坏时抛错，交由启动流程提示）。 */
  async ensure(): Promise<AppSettings> {
    const existing = await readJsonFileIfExists(this.filePath);
    if (existing === null) {
      const settings: AppSettings = {
        dataVersion: DATA_VERSION,
        schemaVersion: SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
      };
      await writeJsonFile(this.filePath, settings);
      return settings;
    }
    return validateSettings(existing);
  }

  async get(): Promise<AppSettings> {
    return validateSettings(await readJsonFile(this.filePath));
  }
}

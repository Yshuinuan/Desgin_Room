/** 数据根目录：默认 `文档\奇物收藏室`，`QWS_DATA_ROOT` 优先（R2）。 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  APP_NAME,
  DIR_CHARACTERS,
  DIR_EXPORTS,
  DIR_IMAGES,
  DIR_TEMPLATES,
  DIR_TERMS,
} from '../../shared/constants';
import type { AppSettings } from '../../shared/types';
import { QwsError, errorMessage } from './errors';
import { SettingsRepository } from './settingsRepo';
import { TemplateRepository } from './templateRepo';

/** 解析数据根：环境变量优先，其次 Electron 的「文档」目录。 */
export function resolveDataRoot(documentsDir: string, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.QWS_DATA_ROOT?.trim();
  if (override) return path.resolve(override);
  return path.join(documentsDir, APP_NAME);
}

/** 首次启动需要创建的目录（R2）。 */
export function dataRootDirectories(): string[] {
  return [
    DIR_CHARACTERS,
    DIR_TERMS,
    path.join(DIR_TERMS, DIR_IMAGES),
    DIR_TEMPLATES,
    DIR_EXPORTS,
  ];
}

export interface EnsureDataRootResult {
  root: string;
  /** 目录不可写时为 false，随后所有写操作都会被拒绝。 */
  writable: boolean;
  error?: string;
  settings: AppSettings | null;
  warnings: string[];
}

/**
 * 创建数据目录结构与 `设置.json`/模板。可重复调用，不覆盖已有数据。
 * 目录不可写时返回可读错误，由主进程弹窗提示并停止写入（R2）。
 */
export async function ensureDataRoot(root: string): Promise<EnsureDataRootResult> {
  const warnings: string[] = [];
  let settings: AppSettings | null = null;

  try {
    await mkdir(root, { recursive: true });
    for (const directory of dataRootDirectories()) {
      await mkdir(path.join(root, directory), { recursive: true });
    }
  } catch (error) {
    return {
      root,
      writable: false,
      error: `数据目录不可写：${root}（${errorMessage(error)}）`,
      settings: null,
      warnings,
    };
  }

  try {
    settings = await new SettingsRepository(root).ensure();
  } catch (error) {
    warnings.push(`设置.json 读取失败：${errorMessage(error)}`);
  }

  try {
    await new TemplateRepository(root).ensureDefaults();
  } catch (error) {
    warnings.push(`默认模板写入失败：${errorMessage(error)}`);
  }

  try {
    const probePath = path.join(root, `.qws-write-test-${process.pid}`);
    await writeFile(probePath, 'ok', 'utf8');
    await rm(probePath, { force: true });
  } catch (error) {
    return {
      root,
      writable: false,
      error: `数据目录不可写：${root}（${errorMessage(error)}）`,
      settings,
      warnings,
    };
  }

  return { root, writable: true, settings, warnings };
}

/** 写操作统一入口：目录不可写时抛出明确错误，不静默丢数据。 */
export function assertWritable(writable: boolean, root: string): void {
  if (writable) return;
  throw new QwsError('DATA_ROOT_UNAVAILABLE', `数据目录不可写，已停止保存：${root}`, { root });
}

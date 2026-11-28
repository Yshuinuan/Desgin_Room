/** 数据根目录：默认 `文档\奇物收藏室`，`QWS_DATA_ROOT` 优先（R2、06 §8）。 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  APP_NAME,
  DIR_CHARACTERS,
  DIR_EXPORTS,
  DIR_IMAGES,
  DIR_TERMS,
  SCHEMA_VERSION,
} from '../../shared/constants';
import type { AppSettings, KindConfig } from '../../shared/types';
import { QwsError, errorMessage } from './errors';
import { KindRepository } from './kindsRepo';
import { migrateLegacyData, type MigrationResult } from './migration';
import { SettingsRepository } from './settingsRepo';

/** 解析数据根：环境变量优先，其次 Electron 的「文档」目录。 */
export function resolveDataRoot(documentsDir: string, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.QWS_DATA_ROOT?.trim();
  if (override) return path.resolve(override);
  return path.join(documentsDir, APP_NAME);
}

/** 首次启动需要创建的目录（v3 结构；旧 `模板/` 不再创建）。 */
export function dataRootDirectories(): string[] {
  return [DIR_CHARACTERS, DIR_TERMS, path.join(DIR_TERMS, DIR_IMAGES), DIR_EXPORTS];
}

export interface EnsureDataRootResult {
  root: string;
  /** 目录不可写 / 迁移失败 / 数据版本过新时为 false，随后所有写操作都会被拒绝。 */
  writable: boolean;
  error?: string;
  settings: AppSettings | null;
  warnings: string[];
  /** 本次启动是否做了 v1→v3 迁移。 */
  migration?: MigrationResult;
}

async function readCharacterKind(
  kindsRepo: KindRepository,
  warnings: string[],
): Promise<KindConfig | undefined> {
  try {
    return (await kindsRepo.getAll()).find((kind) => kind.id === 'character');
  } catch (error) {
    warnings.push(`品类配置读取失败：${errorMessage(error)}`);
    return undefined;
  }
}

/**
 * 创建数据目录结构与设置。可重复调用，不覆盖已有数据。
 * 顺序：建根 → 检查 schema（>3 拒绝）→ 旧数据迁移 → 建目录 → 品类（含旧模板合并）→ 设置 → 写权限探测。
 */
export async function ensureDataRoot(root: string): Promise<EnsureDataRootResult> {
  const warnings: string[] = [];
  let settings: AppSettings | null = null;
  let migration: MigrationResult | undefined;

  try {
    await mkdir(root, { recursive: true });
  } catch (error) {
    return {
      root,
      writable: false,
      error: `数据目录不可写：${root}（${errorMessage(error)}）`,
      settings: null,
      warnings,
    };
  }

  const settingsRepo = new SettingsRepository(root);
  const kindsRepo = new KindRepository(root);
  let fromSchema: number | undefined;
  try {
    fromSchema = (await settingsRepo.schemaVersion()) ?? undefined;
  } catch (error) {
    warnings.push(`设置.json 读取失败：${errorMessage(error)}`);
  }
  if (fromSchema !== undefined && fromSchema > SCHEMA_VERSION) {
    return {
      root,
      writable: false,
      error: `数据版本 ${fromSchema} 高于当前支持的 ${SCHEMA_VERSION}，请升级应用（不要用旧版本写入新数据）`,
      settings: null,
      warnings,
    };
  }

  const characterKind = await readCharacterKind(kindsRepo, warnings);
  try {
    migration = await migrateLegacyData(root, {
      fromSchema,
      characterKind,
      log: (message) => console.log(message),
    });
    if (migration.migrated) {
      console.log(
        `[qws] 已迁移 ${migration.copied} 个收藏品；旧目录备份为 ${migration.backupDir}`,
      );
    }
  } catch (error) {
    return {
      root,
      writable: false,
      error: `旧数据迁移失败，已停止写入（旧数据未删除，可修复后重跑）：${errorMessage(error)}`,
      settings: null,
      warnings,
    };
  }

  try {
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
      migration,
    };
  }

  try {
    const ensuredKinds = await kindsRepo.ensureDefaults();
    if (ensuredKinds.created) {
      console.log('[qws] 已生成默认品类配置 品类.json');
      if (ensuredKinds.mergedLegacyTemplates) {
        console.log('[qws] 已把旧 模板/服装.json、动作.json 合并进 character 预设（旧文件保留）');
      }
    }
  } catch (error) {
    warnings.push(`品类配置初始化失败：${errorMessage(error)}`);
  }

  try {
    settings = await settingsRepo.ensure(
      migration?.migrated && migration.backupDir
        ? {
            at: new Date().toISOString(),
            fromSchema: fromSchema ?? 2,
            backupDir: migration.backupDir,
            copiedCount: migration.copied,
          }
        : undefined,
    );
  } catch (error) {
    warnings.push(`设置.json 读取失败：${errorMessage(error)}`);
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
      migration,
    };
  }

  return { root, writable: true, settings, warnings, migration };
}

/** 写操作统一入口：目录不可写时抛出明确错误，不静默丢数据。 */
export function assertWritable(writable: boolean, root: string): void {
  if (writable) return;
  throw new QwsError('DATA_ROOT_UNAVAILABLE', `数据目录不可写，已停止保存：${root}`, { root });
}

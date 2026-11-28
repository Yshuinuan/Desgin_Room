/**
 * 旧数据迁移（06 §8.3、任务书 R2/R3）：
 * - `角色/` 逐目录复制到 `收藏品/`，`角色.json` → `收藏品.json`，类别补 kindId、容器补 parentId。
 * - 复制到临时目录、校验通过后原子改名；绝不覆盖已有目标；全部完成后才把旧目录改名为 `角色-v1备份`。
 * - 幂等：已完整迁移的目录跳过；失败不删旧目录、不写 v3 设置，重跑可继续。
 */

import { cp, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  DIR_CHARACTERS,
  DIR_IMAGES,
  DIR_LEGACY_BACKUP,
  DIR_LEGACY_CHARACTERS,
  FILE_CANVAS,
  FILE_COLLECTION,
  FILE_LEGACY_CHARACTER,
} from '../../shared/constants';
import { createBuiltinKinds } from '../../shared/kinds';
import { createId } from '../../shared/ids';
import type { CanvasDoc, CharacterMeta, KindConfig } from '../../shared/types';
import { fileExists, readJsonFile, writeJsonFile } from './atomic';
import { QwsError, errorMessage } from './errors';
import { validateCanvasDoc, validateCharacterMeta } from './validate';

export interface MigrationOptions {
  fromSchema?: number;
  /** 当前品类配置里的 character；缺省用内置默认。 */
  characterKind?: KindConfig;
  log?: (message: string) => void;
}

export interface MigrationResult {
  migrated: boolean;
  skipped: boolean;
  fromSchema?: number;
  backupDir?: string;
  copied: number;
  warnings: string[];
}

interface FolderStats {
  count: number;
  bytes: number;
}

async function directoryStats(directory: string): Promise<FolderStats> {
  let count = 0;
  let bytes = 0;
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { count: 0, bytes: 0 };
    throw error;
  }
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = await directoryStats(entryPath);
      count += nested.count;
      bytes += nested.bytes;
    } else if (entry.isFile()) {
      const info = await stat(entryPath);
      count += 1;
      bytes += info.size;
    }
  }
  return { count, bytes };
}

function asRecord(raw: unknown, filePath: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new QwsError('PARSE_ERROR', `旧数据不是可迁移的 JSON 对象：${filePath}`, { path: filePath });
  }
  return raw as Record<string, unknown>;
}

/** 给 `角色.json` 内容补 kindId，并走 v3 校验（保留旧字段）。 */
function migrateMeta(raw: unknown, filePath: string): CharacterMeta {
  const record = asRecord(raw, filePath);
  return validateCharacterMeta({ ...record, kindId: record.kindId ?? 'character' });
}

/** 给 `画布.json` 的类别补 kindId、容器补 parentId，并走 v3 校验。 */
function migrateCanvas(raw: unknown, filePath: string, characterId: string, kind: KindConfig): CanvasDoc {
  const record = asRecord(raw, filePath);
  const categories = Array.isArray(record.categories)
    ? record.categories.map((item) => {
        const category = item as Record<string, unknown>;
        return { ...category, kindId: category.kindId ?? category.kind };
      })
    : record.categories;
  const containers = Array.isArray(record.containers)
    ? record.containers.map((item) => ({
        ...(item as Record<string, unknown>),
        parentId: (item as Record<string, unknown>).parentId ?? null,
      }))
    : record.containers;
  return validateCanvasDoc({ ...record, categories, containers }, characterId, { kind });
}

async function readLegacyMeta(folderPath: string): Promise<{ raw: unknown; fileName: string }> {
  const candidates = [FILE_LEGACY_CHARACTER, FILE_COLLECTION];
  for (const fileName of candidates) {
    const filePath = path.join(folderPath, fileName);
    if (await fileExists(filePath)) return { raw: await readJsonFile(filePath), fileName };
  }
  throw new QwsError('NOT_FOUND', `旧收藏品缺少元信息文件：${folderPath}`, { path: folderPath });
}

/** 校验目标目录已是完整迁移结果；并确认与源是同一收藏品。 */
async function verifyTarget(
  sourceFolder: string,
  targetFolder: string,
  kind: KindConfig,
): Promise<void> {
  const sourceMeta = migrateMeta((await readLegacyMeta(sourceFolder)).raw, sourceFolder);
  const targetMetaRaw = await readJsonFile(path.join(targetFolder, FILE_COLLECTION));
  const targetMeta = validateCharacterMeta(targetMetaRaw);
  if (targetMeta.id !== sourceMeta.id) {
    throw new QwsError(
      'VALIDATION_ERROR',
      `迁移中止：目标目录 ${targetFolder} 已属于另一个收藏品（id ${targetMeta.id}）`,
      { path: targetFolder },
    );
  }
  const targetCanvas = await readJsonFile(path.join(targetFolder, FILE_CANVAS));
  validateCanvasDoc(targetCanvas, targetMeta.id, { kind });

  const sourceImages = await directoryStats(path.join(sourceFolder, DIR_IMAGES));
  const targetImages = await directoryStats(path.join(targetFolder, DIR_IMAGES));
  if (sourceImages.count !== targetImages.count || sourceImages.bytes !== targetImages.bytes) {
    throw new QwsError(
      'VALIDATION_ERROR',
      `迁移中止：目标目录 ${targetFolder} 的图片数量/大小与源不一致`,
      { path: targetFolder, source: sourceImages, target: targetImages },
    );
  }
}

async function allocateBackupName(root: string): Promise<string> {
  let candidate = DIR_LEGACY_BACKUP;
  let counter = 1;
  while (await fileExists(path.join(root, candidate))) {
    counter += 1;
    candidate = `${DIR_LEGACY_BACKUP}-${counter}`;
  }
  return candidate;
}

async function migrateOneFolder(
  sourceFolder: string,
  targetFolder: string,
  kind: KindConfig,
): Promise<void> {
  if (await fileExists(targetFolder)) {
    // 已有目标：只有校验完整才跳过，绝不覆盖，避免把用户数据写坏。
    await verifyTarget(sourceFolder, targetFolder, kind);
    return;
  }
  const parent = path.dirname(targetFolder);
  const tempFolder = path.join(
    parent,
    `.migrating-${path.basename(targetFolder)}-${createId(6)}`,
  );
  try {
    await cp(sourceFolder, tempFolder, { recursive: true, force: false, errorOnExist: false });
    const metaFile = await readLegacyMeta(tempFolder);
    const meta = migrateMeta(metaFile.raw, sourceFolder);
    const canvasRaw = await readJsonFile(path.join(tempFolder, FILE_CANVAS));
    const canvas = migrateCanvas(canvasRaw, sourceFolder, meta.id, kind);

    await writeJsonFile(path.join(tempFolder, FILE_COLLECTION), meta);
    await writeJsonFile(path.join(tempFolder, FILE_CANVAS), canvas);
    if (metaFile.fileName !== FILE_COLLECTION) {
      await rm(path.join(tempFolder, FILE_LEGACY_CHARACTER), { force: true });
    }

    const sourceImages = await directoryStats(path.join(sourceFolder, DIR_IMAGES));
    const targetImages = await directoryStats(path.join(tempFolder, DIR_IMAGES));
    if (sourceImages.count !== targetImages.count || sourceImages.bytes !== targetImages.bytes) {
      throw new QwsError('VALIDATION_ERROR', `迁移复制校验失败：${sourceFolder}`, {
        path: sourceFolder,
        source: sourceImages,
        target: targetImages,
      });
    }
    await rename(tempFolder, targetFolder);
  } catch (error) {
    await rm(tempFolder, { recursive: true, force: true }).catch(() => undefined);
    if (error instanceof QwsError) throw error;
    throw new QwsError(
      'IO_ERROR',
      `迁移失败：${sourceFolder}（${errorMessage(error)}；旧数据未删除）`,
      { path: sourceFolder },
    );
  }
}

/**
 * 迁移旧 `角色/` → `收藏品/`，成功后把旧目录改名为 `角色-v1备份`。
 * 无旧目录时返回 skipped，不创建备份目录。
 */
export async function migrateLegacyData(
  root: string,
  options: MigrationOptions = {},
): Promise<MigrationResult> {
  const legacyDir = path.join(root, DIR_LEGACY_CHARACTERS);
  const targetDir = path.join(root, DIR_CHARACTERS);
  if (!(await fileExists(legacyDir))) {
    return { migrated: false, skipped: true, copied: 0, warnings: [] };
  }

  const kind = options.characterKind ?? createBuiltinKinds().find((item) => item.id === 'character');
  if (!kind) throw new QwsError('VALIDATION_ERROR', '品类配置缺少 character，无法迁移');

  const warnings: string[] = [];
  let folders: string[] = [];
  try {
    folders = (await readdir(legacyDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  } catch (error) {
    throw new QwsError('IO_ERROR', `读取旧角色目录失败：${legacyDir}（${errorMessage(error)}）`, {
      path: legacyDir,
    });
  }

  await mkdir(targetDir, { recursive: true });
  // 清掉上次中断留下的临时迁移目录（只匹配本模块命名，不会动正式目录）。
  try {
    const entries = await readdir(targetDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('.migrating-')) {
        await rm(path.join(targetDir, entry.name), { recursive: true, force: true });
      }
    }
  } catch {
    /* 清理失败不阻塞迁移；正式目录不受影响。 */
  }
  let copied = 0;
  for (const folder of folders) {
    const sourceFolder = path.join(legacyDir, folder);
    const targetFolder = path.join(targetDir, folder);
    const existed = await fileExists(targetFolder);
    await migrateOneFolder(sourceFolder, targetFolder, kind);
    if (!existed) copied += 1;
    options.log?.(`[migrate] ${existed ? '已存在，校验通过' : '已迁移'}：${folder}`);
  }

  // 全量校验通过后才改名备份，保证失败时旧目录仍可用。
  const backupDir = await allocateBackupName(root);
  try {
    await rename(legacyDir, path.join(root, backupDir));
  } catch (error) {
    throw new QwsError(
      'IO_ERROR',
      `迁移已复制但旧目录改名失败：${legacyDir}（${errorMessage(error)}；可重跑）`,
      { path: legacyDir, backupDir },
    );
  }

  return {
    migrated: true,
    skipped: false,
    fromSchema: options.fromSchema,
    backupDir,
    copied,
    warnings,
  };
}

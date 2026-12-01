/** 词条仓库：全局唯一、引用扫描、删除保护、参考图目录、图库扫描/归类/删图、原名 sidecar（R10、R4、08、P0e）。 */

import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  ALLOWED_IMAGE_EXTENSIONS,
  DIR_IMAGES,
  DIR_TERMS,
  LEGACY_TERM_KIND_IDS,
  THUMBNAIL_IMAGE_EXTENSIONS,
} from '../../shared/constants';
import { normalizeTermName, scanTermReferences } from '../../shared/domain';
import { createId, fileExtension, sanitizeFileBaseName, shortId } from '../../shared/ids';
import type {
  KindConfig,
  Term,
  TermReferenceImage,
  TermReferenceScan,
  TermWithStats,
} from '../../shared/types';
import type {
  AssignImagesInput,
  AssignImagesResult,
  AssignImagesTermResult,
  DeleteImagesInput,
  DeleteImagesResult,
  DeleteImagesFailure,
  ImageLibraryItem,
  ImageLibraryReference,
  ImageLibraryResult,
  RemoveImageResult,
  TermInput,
  TermSaveResult,
} from '../../shared/ipc';
import { isSafeFileName, termThumbnailUrl } from '../../shared/urls';
import type { CharacterScanResult } from './characterRepo';
import { fileExists, readJsonFile, writeJsonFile } from './atomic';
import { QwsError, errorMessage } from './errors';
import { getThumbnailStore } from './thumbnails';
import { getTermImageNameStore } from './termImageNames';
import { validateTerm } from './validate';

const LEGACY_TERM_KINDS = new Set<string>(LEGACY_TERM_KIND_IDS);

export interface TermSaveOptions {
  /** 仅供种子 / 测试固定 id 使用；正常调用不传。 */
  id?: string;
  createdAt?: Date;
}

interface TermFile {
  term: Term;
  filePath: string;
}

/**
 * 编辑词条时只更新 fileName/originalName，不能把已有 addedAt 丢掉（08 §3.3）。
 * 只对同一个 fileName 保留旧字段；input 里没有的图视为用户移除，不自动加回。
 */
function mergeReferenceImages(
  images: readonly TermReferenceImage[],
  existing?: readonly TermReferenceImage[],
): TermReferenceImage[] {
  const previous = new Map((existing ?? []).map((image) => [image.fileName, image]));
  return images.map((image) => {
    const before = previous.get(image.fileName);
    const merged: TermReferenceImage = {
      fileName: image.fileName,
      originalName: image.originalName || before?.originalName || '',
    };
    const addedAt = image.addedAt ?? before?.addedAt;
    if (addedAt) merged.addedAt = addedAt;
    return merged;
  });
}

function isThumbnailSupported(fileName: string): boolean {
  return (THUMBNAIL_IMAGE_EXTENSIONS as readonly string[]).includes(fileExtension(fileName));
}

function latestAddedAt(values: readonly string[] | undefined): string | undefined {
  if (!values || values.length === 0) return undefined;
  let latest: string | undefined;
  let latestTime = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    const time = Date.parse(value);
    if (Number.isFinite(time) && time > latestTime) {
      latestTime = time;
      latest = value;
    }
  }
  return latest;
}

export class TermRepository {
  private readonly termsDir: string;
  private readonly imagesDir: string;
  private readonly root: string;

  constructor(
    root: string,
    private readonly scanCharacterDocs: () => Promise<CharacterScanResult>,
    private readonly getKinds: () => Promise<KindConfig[]> = async () => [],
  ) {
    this.root = root;
    this.termsDir = path.join(root, DIR_TERMS);
    this.imagesDir = path.join(this.termsDir, DIR_IMAGES);
  }

  async ensureDir(): Promise<void> {
    await mkdir(this.imagesDir, { recursive: true });
  }

  getImagesDir(): string {
    return this.imagesDir;
  }

  /** 全部词条，按名称排序（P3 负责自己的排序与筛选）。 */
  async list(): Promise<Term[]> {
    const files = await this.loadAllFiles();
    return files
      .map((file) => file.term)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  }

  /** 词条 + 引用数；引用数按画布上的词条卡数量算。 */
  async listWithStats(): Promise<TermWithStats[]> {
    const [terms, scan] = await Promise.all([this.list(), this.scanCharacterDocs()]);
    if (scan.failures.length > 0) {
      console.warn(
        `[qws] 有 ${scan.failures.length} 个角色目录无法读取，词条引用数可能偏低：` +
          scan.failures.map((failure) => failure.path).join('；'),
      );
    }
    const counts = new Map<string, number>();
    for (const { doc } of scan.docs) {
      for (const element of doc.elements) {
        if (element.type !== 'termCard') continue;
        counts.set(element.termId, (counts.get(element.termId) ?? 0) + 1);
      }
    }
    return terms.map((term) => ({ ...term, referenceCount: counts.get(term.id) ?? 0 }));
  }

  /**
   * 词条图库数据（08 §3.2）：磁盘图片 ∪ 词条引用。
   * 只 readdir 一次 + 读全部词条 JSON + 每张图 stat；不读原图，不生成缩略图。
   */
  async imageLibrary(): Promise<ImageLibraryResult> {
    const [files, pool, sidecarNames] = await Promise.all([
      this.loadAllFiles(),
      this.readImagePool(),
      getTermImageNameStore(this.root).read(),
    ]);
    const references = new Map<string, ImageLibraryReference[]>();
    const originalNames = new Map<string, string>();
    const addedAts = new Map<string, string[]>();

    for (const { term } of files) {
      for (const image of term.images) {
        const list = references.get(image.fileName) ?? [];
        if (!list.some((reference) => reference.termId === term.id)) {
          list.push({ termId: term.id, termName: term.name });
        }
        references.set(image.fileName, list);
        if (image.originalName.trim() && !originalNames.has(image.fileName)) {
          originalNames.set(image.fileName, image.originalName.trim());
        }
        if (image.addedAt) {
          const times = addedAts.get(image.fileName) ?? [];
          times.push(image.addedAt);
          addedAts.set(image.fileName, times);
        }
      }
    }

    const names = new Set<string>([...pool.keys(), ...references.keys()]);
    const images: ImageLibraryItem[] = [];
    for (const fileName of names) {
      const stats = pool.get(fileName);
      const missing = !stats;
      const image: ImageLibraryItem = {
        fileName,
        originalName: originalNames.get(fileName) ?? sidecarNames[fileName] ?? fileName,
        missing,
        references: references.get(fileName) ?? [],
        thumbnailUrl:
          !missing && isThumbnailSupported(fileName) ? termThumbnailUrl(fileName) : null,
      };
      if (stats) {
        image.sizeBytes = stats.sizeBytes;
        image.mtime = stats.mtime;
      }
      const addedAt = latestAddedAt(addedAts.get(fileName)) ?? stats?.mtime;
      if (addedAt) image.addedAt = addedAt;
      images.push(image);
    }
    images.sort((a, b) => a.fileName.localeCompare(b.fileName, 'zh-Hans-CN'));
    return {
      images,
      orphanCount: images.filter((image) => !image.missing && image.references.length === 0).length,
    };
  }

  /**
   * 批量归类（08 §3.2/R3）：同一批图 × 多个词条。
   * 先校验全部文件和词条，再写；已存在的图跳过，不覆盖 addedAt/originalName。
   */
  async assignImages(input: AssignImagesInput): Promise<AssignImagesResult> {
    const fileNames = [...new Set((input?.fileNames ?? []).filter((name) => typeof name === 'string'))];
    const termIds = [...new Set((input?.termIds ?? []).filter((id) => typeof id === 'string'))];
    if (fileNames.length === 0 || termIds.length === 0) {
      return { updated: [], addedCount: 0, skippedCount: 0 };
    }

    const missingFiles: string[] = [];
    for (const fileName of fileNames) {
      if (!this.isPoolImageName(fileName) || !(await this.isPoolFile(fileName))) {
        missingFiles.push(fileName);
      }
    }
    if (missingFiles.length > 0) {
      throw new QwsError('NOT_FOUND', `图片不存在：${missingFiles.join('、')}`, {
        missing: missingFiles,
      });
    }

    const files = await this.loadAllFiles();
    const byId = new Map(files.map((file) => [file.term.id, file]));
    const missingTermIds = termIds.filter((termId) => !byId.has(termId));
    if (missingTermIds.length > 0) {
      throw new QwsError('NOT_FOUND', `词条不存在：${missingTermIds.join('、')}`, {
        missingTermIds,
      });
    }

    const namesStore = getTermImageNameStore(this.root);
    const sidecarNames = await namesStore.read();
    const now = new Date().toISOString();
    const updated: AssignImagesTermResult[] = [];
    const sidecarUpdates: Array<[string, string]> = [];
    let addedCount = 0;
    let skippedCount = 0;

    for (const termId of termIds) {
      const file = byId.get(termId) as TermFile;
      const term = file.term;
      const known = new Set(term.images.map((image) => image.fileName));
      const existingNames = new Map(
        term.images
          .filter((image) => image.originalName.trim())
          .map((image) => [image.fileName, image.originalName.trim()] as const),
      );
      const images = [...term.images];
      const added: string[] = [];
      const skipped: string[] = [];

      for (const fileName of fileNames) {
        if (known.has(fileName)) {
          skipped.push(fileName);
          continue;
        }
        const mapped = input.originalNames?.[fileName];
        const originalName =
          (typeof mapped === 'string' ? mapped.trim() : '') ||
          existingNames.get(fileName) ||
          sidecarNames[fileName] ||
          fileName;
        images.push({ fileName, originalName, addedAt: now });
        known.add(fileName);
        added.push(fileName);
        sidecarUpdates.push([fileName, originalName]);
      }

      if (added.length > 0) {
        const validated = validateTerm({ ...term, images, updatedAt: now }, term.id);
        await writeJsonFile(file.filePath, validated);
        updated.push({ term: validated, added, skipped });
      } else {
        updated.push({ term, added: [], skipped });
      }
      addedCount += added.length;
      skippedCount += skipped.length;
    }

    try {
      await namesStore.setManyIfMissing(sidecarUpdates);
    } catch (error) {
      console.warn(`[qws] 原始名 sidecar 写入失败（词条已保存）：${errorMessage(error)}`);
    }
    return { updated, addedCount, skippedCount };
  }

  /** 从单个词条移除关联（08 R4）；文件与缩略图不动，图本来没关联则 no-op。 */
  async removeImage(termId: string, fileName: string): Promise<RemoveImageResult> {
    if (!isSafeFileName(fileName)) {
      throw new QwsError('INVALID_INPUT', `文件名不合法：${String(fileName)}`, { fileName });
    }
    const files = await this.loadAllFiles();
    const target = files.find((file) => file.term.id === termId);
    if (!target) throw new QwsError('NOT_FOUND', `词条不存在：${termId}`, { termId });
    if (!target.term.images.some((image) => image.fileName === fileName)) {
      return { removed: false, term: target.term };
    }

    const now = new Date().toISOString();
    const images = target.term.images.filter((image) => image.fileName !== fileName);
    const validated = validateTerm({ ...target.term, images, updatedAt: now }, target.term.id);
    await writeJsonFile(target.filePath, validated);
    return { removed: true, term: validated };
  }

  /**
   * 彻底删除图片（08 R4）：从所有词条移除关联 + 删原图 + 删缩略图。
   * 逐文件尽量处理；先写入词条变更，再删磁盘，避免留下悬空引用。
   */
  async deleteImages(input: DeleteImagesInput): Promise<DeleteImagesResult> {
    const requested = [...new Set((input?.fileNames ?? []).filter((name) => typeof name === 'string'))];
    const result: DeleteImagesResult = { deleted: [], missing: [], failures: [] };
    if (requested.length === 0) return result;

    const failures: DeleteImagesFailure[] = [];
    const safeFiles: string[] = [];
    for (const fileName of requested) {
      if (!this.isPoolImageName(fileName)) {
        failures.push({ fileName, message: '文件名不合法或不是支持的图片格式' });
        continue;
      }
      safeFiles.push(fileName);
    }
    if (safeFiles.length === 0) {
      result.failures = failures;
      return result;
    }

    const files = await this.loadAllFiles();
    const removeSet = new Set(safeFiles);
    const now = new Date().toISOString();
    const changed: TermFile[] = [];
    for (const file of files) {
      if (!file.term.images.some((image) => removeSet.has(image.fileName))) continue;
      const images = file.term.images.filter((image) => !removeSet.has(image.fileName));
      changed.push({
        term: validateTerm({ ...file.term, images, updatedAt: now }, file.term.id),
        filePath: file.filePath,
      });
    }
    for (const file of changed) {
      await writeJsonFile(file.filePath, file.term);
    }

    const thumbnails = getThumbnailStore(this.root);
    for (const fileName of safeFiles) {
      const imagePath = path.join(this.imagesDir, fileName);
      try {
        if (await fileExists(imagePath)) {
          await rm(imagePath, { force: true });
          result.deleted.push(fileName);
        } else {
          result.missing.push(fileName);
        }
      } catch (error) {
        failures.push({ fileName, message: errorMessage(error) });
        continue;
      }
      try {
        await thumbnails.remove(fileName);
      } catch (error) {
        failures.push({ fileName, message: `缩略图删除失败：${errorMessage(error)}` });
      }
    }
    result.failures = failures;

    // 只清 deleted + missing；rm 失败的文件可能还在，sidecar 保留。
    const sidecarClears = [...result.deleted, ...result.missing];
    if (sidecarClears.length > 0) {
      try {
        await getTermImageNameStore(this.root).remove(sidecarClears);
      } catch (error) {
        console.warn(`[qws] 原始名 sidecar 清理失败（图片删除已完成）：${errorMessage(error)}`);
      }
    }
    return result;
  }

  async save(input: TermInput, options: TermSaveOptions = {}): Promise<TermSaveResult> {
    const name = (input?.name ?? '').trim();
    if (name.length === 0) throw new QwsError('INVALID_INPUT', '词条名称不能为空');
    const kind = input.kind ?? 'other';
    if (!(await this.isAllowedKind(kind))) {
      throw new QwsError('INVALID_INPUT', `词条类型不合法：${String(kind)}`, { kind });
    }

    const files = await this.loadAllFiles();
    const existing = input.id ? files.find((file) => file.term.id === input.id) : undefined;
    if (input.id && !existing) {
      throw new QwsError('NOT_FOUND', `词条不存在：${input.id}`, { termId: input.id });
    }

    const normalized = normalizeTermName(name);
    const duplicate = files.find(
      (file) => file.term.id !== input.id && normalizeTermName(file.term.name) === normalized,
    );
    if (duplicate) {
      throw new QwsError(
        'DUPLICATE_NAME',
        `词条「${name}」已存在（${duplicate.term.name}），可以用别名区分`,
        { termId: duplicate.term.id, name: duplicate.term.name },
      );
    }

    const now = options.createdAt ?? new Date();
    const term: Term = {
      id: existing?.term.id ?? options.id ?? createId(),
      name,
      aliases: [...(input.aliases ?? existing?.term.aliases ?? [])],
      kind,
      summary: input.summary ?? existing?.term.summary ?? '',
      points: [...(input.points ?? existing?.term.points ?? [])],
      images: mergeReferenceImages(
        input.images ?? existing?.term.images ?? [],
        existing?.term.images,
      ),
      createdAt: existing?.term.createdAt ?? now.toISOString(),
      updatedAt: now.toISOString(),
    };

    if (!existing && options.id) {
      // 固定 id 只给种子用；若同 id 已存在则拒绝，避免覆盖用户数据
      const conflict = files.find((file) => file.term.id === options.id);
      if (conflict) {
        throw new QwsError('VALIDATION_ERROR', `词条 id 已存在：${options.id}`, {
          termId: options.id,
        });
      }
    }

    const validated = validateTerm(term, term.id);
    const filePath = path.join(this.termsDir, this.fileNameFor(validated));
    await writeJsonFile(filePath, validated);

    if (existing && existing.filePath !== filePath) {
      await rm(existing.filePath, { force: true }).catch(() => undefined);
    }
    return { term: validated, created: !existing };
  }

  /** 删除词条：还有引用时拒绝；只属于它的参考图一并删除（R10）。 */
  async remove(termId: string): Promise<void> {
    const files = await this.loadAllFiles();
    const target = files.find((file) => file.term.id === termId);
    if (!target) throw new QwsError('NOT_FOUND', `词条不存在：${termId}`, { termId });

    const scan = await this.scanCharacterDocs();
    if (scan.failures.length > 0) {
      throw new QwsError(
        'VALIDATION_ERROR',
        `有 ${scan.failures.length} 个角色文档无法读取，无法确认词条引用，已拒绝删除`,
        { failures: scan.failures },
      );
    }
    const references = scanTermReferences(scan.docs, termId);
    if (references.count > 0) {
      throw new QwsError('IN_USE', `词条「${target.term.name}」还有 ${references.count} 处引用`, {
        count: references.count,
        references: references.references,
        termId,
      });
    }

    await rm(target.filePath, { force: true });

    // 参考图是共享的（按内容哈希命名）；只有不再被任何词条引用时才删文件。
    const usedByOthers = new Set<string>();
    for (const file of files) {
      if (file.term.id === termId) continue;
      for (const image of file.term.images) usedByOthers.add(image.fileName);
    }
    const thumbnails = getThumbnailStore(this.root);
    const removedNames: string[] = [];
    for (const image of target.term.images) {
      if (usedByOthers.has(image.fileName)) continue;
      let removed = true;
      try {
        await rm(path.join(this.imagesDir, image.fileName), { force: true });
      } catch {
        removed = false;
      }
      await thumbnails.remove(image.fileName).catch(() => undefined);
      if (removed) removedNames.push(image.fileName);
    }
    if (removedNames.length > 0) {
      try {
        await getTermImageNameStore(this.root).remove(removedNames);
      } catch (error) {
        console.warn(
          `[qws] 原始名 sidecar 清理失败（词条删除/seed 清理已完成）：${errorMessage(error)}`,
        );
      }
    }
  }

  /** 引用明细：哪些角色、类别、容器用了它（R10、01 §9.4）。 */
  async references(termId: string): Promise<TermReferenceScan> {
    const files = await this.loadAllFiles();
    if (!files.some((file) => file.term.id === termId)) {
      throw new QwsError('NOT_FOUND', `词条不存在：${termId}`, { termId });
    }
    const scan = await this.scanCharacterDocs();
    if (scan.failures.length > 0) {
      throw new QwsError(
        'VALIDATION_ERROR',
        `有 ${scan.failures.length} 个角色文档无法读取，引用统计不完整`,
        { failures: scan.failures },
      );
    }
    return scanTermReferences(scan.docs, termId);
  }

  private fileNameFor(term: Term): string {
    return `${sanitizeFileBaseName(term.name)}-${shortId(term.id, 8)}.json`;
  }

  private isPoolImageName(fileName: string): boolean {
    return (
      isSafeFileName(fileName) &&
      (ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(fileExtension(fileName))
    );
  }

  private async isPoolFile(fileName: string): Promise<boolean> {
    try {
      return (await stat(path.join(this.imagesDir, fileName))).isFile();
    } catch {
      return false;
    }
  }

  /** 图片池根目录（排除 缩略图/ 等目录）；只 stat 元数据，不读原图。 */
  private async readImagePool(): Promise<Map<string, { sizeBytes: number; mtime: string }>> {
    const result = new Map<string, { sizeBytes: number; mtime: string }>();
    let entries;
    try {
      entries = await readdir(this.imagesDir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result;
      throw new QwsError('IO_ERROR', `读取词条图片目录失败：${this.imagesDir}`, {
        path: this.imagesDir,
      });
    }
    const candidates = entries
      .filter(
        (entry) =>
          entry.isFile() &&
          (ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(fileExtension(entry.name)),
      )
      .map((entry) => entry.name);

    let index = 0;
    const worker = async (): Promise<void> => {
      while (true) {
        const current = index;
        index += 1;
        if (current >= candidates.length) return;
        const fileName = candidates[current];
        try {
          const info = await stat(path.join(this.imagesDir, fileName));
          if (!info.isFile()) continue;
          result.set(fileName, {
            sizeBytes: info.size,
            mtime: info.mtime.toISOString(),
          });
        } catch {
          /* 扫描期间被删除：当作不存在，词条引用会显示 missing。 */
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(64, candidates.length) }, () => worker()),
    );
    return result;
  }

  /** 旧六值永远可用；其余必须是某个品类 termKinds 里的 id（全局唯一）。 */
  private async isAllowedKind(kind: string): Promise<boolean> {
    if (LEGACY_TERM_KINDS.has(kind)) return true;
    const kinds = await this.getKinds().catch(() => []);
    return kinds.some((item) => item.termKinds.some((option) => option.id === kind));
  }

  private async listTermFiles(): Promise<string[]> {
    try {
      const entries = await readdir(this.termsDir, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
        .map((entry) => path.join(this.termsDir, entry.name))
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new QwsError('IO_ERROR', `读取词条目录失败：${this.termsDir}（${errorMessage(error)}）`, {
        path: this.termsDir,
      });
    }
  }

  /** 读取全部词条文件；任何一份损坏都抛 PARSE_ERROR（附带路径），不静默跳过。 */
  private async loadAllFiles(): Promise<TermFile[]> {
    const files = await this.listTermFiles();
    const result: TermFile[] = [];
    for (const filePath of files) {
      try {
        const term = validateTerm(await readJsonFile(filePath));
        result.push({ term, filePath });
      } catch (error) {
        if (error instanceof QwsError && error.code === 'PARSE_ERROR') throw error;
        if (error instanceof QwsError && error.code === 'VALIDATION_ERROR') {
          throw new QwsError('PARSE_ERROR', `词条文件内容不合法：${filePath}（${error.message}）`, {
            path: filePath,
          });
        }
        throw error;
      }
    }
    return result;
  }

  /** 供种子脚本清理固定 id 的种子词条（只删固定 id，不动用户词条）。 */
  async removeSeedTerm(termId: string): Promise<void> {
    const files = await this.loadAllFiles();
    const target = files.find((file) => file.term.id === termId);
    if (!target) return;
    await rm(target.filePath, { force: true });
    const usedByOthers = new Set<string>();
    for (const file of files) {
      if (file.term.id === termId) continue;
      for (const image of file.term.images) usedByOthers.add(image.fileName);
    }
    const thumbnails = getThumbnailStore(this.root);
    const removedNames: string[] = [];
    for (const image of target.term.images) {
      if (usedByOthers.has(image.fileName)) continue;
      let removed = true;
      try {
        await rm(path.join(this.imagesDir, image.fileName), { force: true });
      } catch {
        removed = false;
      }
      await thumbnails.remove(image.fileName).catch(() => undefined);
      if (removed) removedNames.push(image.fileName);
    }
    if (removedNames.length > 0) {
      try {
        await getTermImageNameStore(this.root).remove(removedNames);
      } catch (error) {
        console.warn(
          `[qws] 原始名 sidecar 清理失败（词条删除/seed 清理已完成）：${errorMessage(error)}`,
        );
      }
    }
  }
}

/** 词条仓库：全局唯一、引用扫描、删除保护、参考图目录（R10、R4）。 */

import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { DIR_IMAGES, DIR_TERMS, LEGACY_TERM_KIND_IDS } from '../../shared/constants';
import { normalizeTermName, scanTermReferences } from '../../shared/domain';
import { createId, sanitizeFileBaseName, shortId } from '../../shared/ids';
import type { KindConfig, Term, TermReferenceScan, TermWithStats } from '../../shared/types';
import type { TermInput, TermSaveResult } from '../../shared/ipc';
import type { CharacterScanResult } from './characterRepo';
import { readJsonFile, writeJsonFile } from './atomic';
import { QwsError, errorMessage } from './errors';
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

export class TermRepository {
  private readonly termsDir: string;
  private readonly imagesDir: string;

  constructor(
    root: string,
    private readonly scanCharacterDocs: () => Promise<CharacterScanResult>,
    private readonly getKinds: () => Promise<KindConfig[]> = async () => [],
  ) {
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
      images: [...(input.images ?? existing?.term.images ?? [])],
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
    for (const image of target.term.images) {
      if (usedByOthers.has(image.fileName)) continue;
      await rm(path.join(this.imagesDir, image.fileName), { force: true }).catch(() => undefined);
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
    for (const image of target.term.images) {
      if (usedByOthers.has(image.fileName)) continue;
      await rm(path.join(this.imagesDir, image.fileName), { force: true }).catch(() => undefined);
    }
  }
}

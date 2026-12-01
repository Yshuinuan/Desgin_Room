/**
 * 词条图片池「入库文件名 → 原始文件名」sidecar（P0e）。
 *
 * - 路径固定 `词条/图片/原始名.json`，结构 `{version:1,names:{}}`；不当作图片。
 * - 原子写；同一数据根的读改写串行，避免并发导入丢映射。
 * - 文件缺失/坏 JSON/IO 失败都回退空映射并 warn，不阻塞图库。
 * - 已有非空原名不覆盖；只接受图片池根目录的合法图片文件名。
 */

import path from 'node:path';

import {
  ALLOWED_IMAGE_EXTENSIONS,
  DIR_IMAGES,
  DIR_TERMS,
  FILE_TERM_IMAGE_NAMES,
} from '../../shared/constants';
import { fileExtension } from '../../shared/ids';
import { isSafeFileName } from '../../shared/urls';
import { QwsError, errorMessage } from './errors';
import { readJsonFile, writeJsonFile } from './atomic';

export interface TermImageNamesFile {
  version: 1;
  names: Record<string, string>;
}

function warn(message: string): void {
  console.warn(`[qws] ${message}`);
}

function isValidImageFileName(fileName: string): boolean {
  return (
    isSafeFileName(fileName) &&
    (ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(fileExtension(fileName))
  );
}

/** sidecar 里只存文件名，绝不存路径；空值不写。 */
function normalizeOriginalName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return path.basename(trimmed).trim();
}

export class TermImageNameStore {
  readonly filePath: string;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(root: string) {
    this.filePath = path.join(root, DIR_TERMS, DIR_IMAGES, FILE_TERM_IMAGE_NAMES);
  }

  /** 读取映射；缺失/损坏/IO 失败都返回空映射（并 warn），不抛错。 */
  async read(): Promise<Record<string, string>> {
    // 等正在进行的写入完成，避免读到旧快照；write 使用原子替换，不会读到半份。
    await this.chain.catch(() => undefined);
    return this.readNow();
  }

  async get(fileName: string): Promise<string | undefined> {
    const names = await this.read();
    return names[fileName];
  }

  /** 缺才补；已有非空值不覆盖。返回是否写入。 */
  async setIfMissing(fileName: string, originalName: string): Promise<boolean> {
    return this.setManyIfMissing([[fileName, originalName]]).then((count) => count > 0);
  }

  /** 批量缺才补，只写一次；返回新增条数。 */
  async setManyIfMissing(entries: Iterable<readonly [string, string]>): Promise<number> {
    const candidates: Array<[string, string]> = [];
    for (const [fileName, originalName] of entries) {
      const name = normalizeOriginalName(originalName);
      if (!name || !isValidImageFileName(fileName)) continue;
      candidates.push([fileName, name]);
    }
    if (candidates.length === 0) return 0;

    return this.mutate(async () => {
      const names = await this.readNow();
      let added = 0;
      for (const [fileName, originalName] of candidates) {
        if (names[fileName]?.trim()) continue;
        names[fileName] = originalName;
        added += 1;
      }
      if (added > 0) await this.write(names);
      return added;
    });
  }

  /** 删除映射项（文件已删除或本来 missing）；不存在的 key 忽略。 */
  async remove(fileNames: readonly string[]): Promise<number> {
    const targets = [...new Set(fileNames.filter((name) => isValidImageFileName(name)))];
    if (targets.length === 0) return 0;
    return this.mutate(async () => {
      const names = await this.readNow();
      let removed = 0;
      for (const fileName of targets) {
        if (!Object.prototype.hasOwnProperty.call(names, fileName)) continue;
        delete names[fileName];
        removed += 1;
      }
      if (removed > 0) await this.write(names);
      return removed;
    });
  }

  private async readNow(): Promise<Record<string, string>> {
    let raw: unknown;
    try {
      raw = await readJsonFile(this.filePath);
    } catch (error) {
      if (!(error instanceof QwsError && error.code === 'NOT_FOUND')) {
        warn(`原始名 sidecar 读取失败，按空映射处理：${errorMessage(error)}`);
      }
      return {};
    }
    return this.parse(raw);
  }

  private parse(raw: unknown): Record<string, string> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      warn(`原始名 sidecar 结构不合法，按空映射处理：${this.filePath}`);
      return {};
    }
    const record = raw as Record<string, unknown>;
    if (record.version !== 1 || !record.names || typeof record.names !== 'object' || Array.isArray(record.names)) {
      warn(`原始名 sidecar 不是 version:1/names 结构，按空映射处理：${this.filePath}`);
      return {};
    }
    const result: Record<string, string> = {};
    for (const [fileName, value] of Object.entries(record.names as Record<string, unknown>)) {
      if (!isValidImageFileName(fileName)) continue;
      const originalName = normalizeOriginalName(value);
      if (!originalName) continue;
      result[fileName] = originalName;
    }
    return result;
  }

  private async write(names: Record<string, string>): Promise<void> {
    const data: TermImageNamesFile = { version: 1, names };
    await writeJsonFile(this.filePath, data);
  }

  /** 同一实例的读改写串行；任务抛错也继续排后续任务。 */
  private mutate<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => undefined);
    return run;
  }
}

const stores = new Map<string, TermImageNameStore>();

/** 每个数据根一个实例，imageStore 与 termRepo 共用同一份串行队列。 */
export function getTermImageNameStore(root: string): TermImageNameStore {
  const key = path.resolve(root);
  let store = stores.get(key);
  if (!store) {
    store = new TermImageNameStore(key);
    stores.set(key, store);
  }
  return store;
}

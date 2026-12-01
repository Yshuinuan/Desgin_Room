/**
 * 原子写与加载（R5）：
 * - 写：同目录临时文件 → fsync → rename 替换，断电不会留下半个坏文件。
 * - 同一文件的写入串行排队，不允许并发写。
 * - 读：JSON 解析失败返回可读错误（带文件路径），绝不覆盖原文件。
 */

import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { QwsError, errorMessage } from './errors';

const writeQueues = new Map<string, Promise<unknown>>();
let tmpCounter = 0;

/** 同一路径的写操作串行排队；不同路径互不影响。 */
export function enqueueFileWrite<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = path.resolve(filePath);
  const previous = writeQueues.get(key) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  writeQueues.set(key, run);
  void run
    .finally(() => {
      if (writeQueues.get(key) === run) writeQueues.delete(key);
    })
    .catch(() => undefined);
  return run;
}

export interface AtomicWriteHooks {
  /**
   * 测试钩子：在 rename 提交前调用，抛错可模拟「写一半失败」。
   * 生产代码不传。
   */
  beforeCommit?: (tmpPath: string) => void | Promise<void>;
}

function createTmpPath(filePath: string): string {
  tmpCounter += 1;
  const suffix = `${process.pid}-${Date.now()}-${tmpCounter}`;
  return `${filePath}.${suffix}.tmp`;
}

async function renameWithRetry(source: string, target: string): Promise<void> {
  const retryCodes = new Set(['EPERM', 'EACCES', 'EBUSY']);
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await rename(source, target);
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (!code || !retryCodes.has(code) || attempt === 3) throw error;
      // Windows 上杀毒/索引器偶尔短暂占用目标文件；重试原子替换，不改变写入语义。
      await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function writeAtomic(
  filePath: string,
  data: string | Uint8Array,
  hooks: AtomicWriteHooks = {},
): Promise<void> {
  const directory = path.dirname(filePath);
  await mkdir(directory, { recursive: true });
  const tmpPath = createTmpPath(filePath);
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(tmpPath, 'w');
    if (typeof data === 'string') await handle.writeFile(data, 'utf8');
    else await handle.writeFile(data);
    await handle.sync();
    await handle.close();
    handle = null;
    if (hooks.beforeCommit) await hooks.beforeCommit(tmpPath);
    await renameWithRetry(tmpPath, filePath);
  } catch (error) {
    if (handle) {
      try {
        await handle.close();
      } catch {
        /* 忽略关闭失败 */
      }
    }
    try {
      await rm(tmpPath, { force: true });
    } catch {
      /* 忽略清理失败 */
    }
    if (error instanceof QwsError) throw error;
    throw new QwsError('IO_ERROR', `写入失败：${filePath}（${errorMessage(error)}）`, {
      path: filePath,
    });
  }
}

export function writeJsonFile(
  filePath: string,
  value: unknown,
  hooks?: AtomicWriteHooks,
): Promise<void> {
  let text: string;
  try {
    text = `${JSON.stringify(value, null, 2)}\n`;
  } catch (error) {
    return Promise.reject(
      new QwsError('VALIDATION_ERROR', `数据无法序列化为 JSON：${errorMessage(error)}`),
    );
  }
  return enqueueFileWrite(filePath, () => writeAtomic(filePath, text, hooks));
}

export function writeTextFile(
  filePath: string,
  text: string,
  hooks?: AtomicWriteHooks,
): Promise<void> {
  return enqueueFileWrite(filePath, () => writeAtomic(filePath, text, hooks));
}

export function writeBinaryFile(
  filePath: string,
  data: Uint8Array,
  hooks?: AtomicWriteHooks,
): Promise<void> {
  return enqueueFileWrite(filePath, () => writeAtomic(filePath, data, hooks));
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readUtf8(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;
    if (nodeError.code === 'ENOENT') {
      throw new QwsError('NOT_FOUND', `文件不存在：${filePath}`, { path: filePath });
    }
    throw new QwsError('IO_ERROR', `读取失败：${filePath}（${errorMessage(error)}）`, {
      path: filePath,
    });
  }
}

/** 读取并解析 JSON；解析失败抛 PARSE_ERROR（带 path），不修改原文件。 */
export async function readJsonFile(filePath: string): Promise<unknown> {
  const text = await readUtf8(filePath);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new QwsError(
      'PARSE_ERROR',
      `JSON 解析失败：${filePath}（${errorMessage(error)}）`,
      { path: filePath },
    );
  }
}

export async function readJsonFileIfExists(filePath: string): Promise<unknown | null> {
  try {
    return await readJsonFile(filePath);
  } catch (error) {
    if (error instanceof QwsError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

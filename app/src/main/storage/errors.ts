/** 统一错误类型：主进程内部抛 QwsError，IPC 层转成 `{ ok:false, error }`。 */

import type { ApiError, ApiErrorCode } from '../../shared/ipc';

export class QwsError extends Error {
  readonly code: ApiErrorCode;
  readonly detail?: unknown;

  constructor(code: ApiErrorCode, message: string, detail?: unknown) {
    super(message);
    this.name = 'QwsError';
    this.code = code;
    this.detail = detail;
  }
}

export function isQwsError(error: unknown): error is QwsError {
  return error instanceof QwsError;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

/** 把任意异常转成 IPC 错误结构；保留 QwsError 的 code/detail。 */
export function toApiError(error: unknown): ApiError {
  if (isQwsError(error)) {
    return { code: error.code, message: error.message, detail: error.detail };
  }
  const nodeError = error as NodeJS.ErrnoException | undefined;
  const code = nodeError?.code;
  if (code === 'ENOENT') {
    return { code: 'NOT_FOUND', message: `文件或目录不存在：${nodeError?.path ?? ''}`.trim() };
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return { code: 'IO_ERROR', message: `没有写入权限：${nodeError?.path ?? ''}`.trim() };
  }
  if (error instanceof SyntaxError) {
    return { code: 'PARSE_ERROR', message: `JSON 解析失败：${error.message}` };
  }
  return { code: 'UNKNOWN', message: errorMessage(error) };
}

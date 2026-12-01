/** `qws://` 图片协议 URL 的生成与解析（R9）。渲染层与主进程共用同一套规则。 */

import { QWS_SCHEME } from './constants';

/** 角色图片 URL：`qws://character/<角色 id>/<文件名>`。 */
export function characterImageUrl(characterId: string, fileName: string): string {
  return `${QWS_SCHEME}://character/${encodeURIComponent(characterId)}/${encodeURIComponent(fileName)}`;
}

/** 词条参考图 URL：`qws://term/<文件名>`。 */
export function termImageUrl(fileName: string): string {
  return `${QWS_SCHEME}://term/${encodeURIComponent(fileName)}`;
}

/** 词条缩略图 URL：`qws://term-thumb/<原文件名>`（首次请求时生成）。 */
export function termThumbnailUrl(fileName: string): string {
  return `${QWS_SCHEME}://term-thumb/${encodeURIComponent(fileName)}`;
}

export type ParsedQwsUrl =
  | { kind: 'character'; characterId: string; fileName: string }
  | { kind: 'term'; fileName: string }
  | { kind: 'term-thumb'; fileName: string };

/** 文件名安全校验：拒绝空、路径分隔符、`.`、`..`、隐藏文件、Windows 非法字符与超长名。 */
export function isSafeFileName(name: string): boolean {
  if (!name || name.length > 255) return false;
  if (name === '.' || name === '..') return false;
  if (name.startsWith('.')) return false;
  if (/[\\/:*?"<>|]/.test(name)) return false;
  if (/[\u0000-\u001f]/.test(name)) return false;
  return true;
}

/** 解析并校验 `qws://` URL；不合法（含路径穿越）返回 null。 */
export function parseQwsUrl(raw: string): ParsedQwsUrl | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${QWS_SCHEME}:`) return null;

  const segments = url.pathname.split('/').filter((segment) => segment.length > 0);
  let decoded: string[];
  try {
    decoded = segments.map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }
  if (decoded.length === 0) return null;
  if (!decoded.every(isSafeFileName)) return null;

  if (url.hostname === 'character') {
    if (decoded.length !== 2) return null;
    const [characterId, fileName] = decoded;
    if (!characterId || !fileName) return null;
    return { kind: 'character', characterId, fileName };
  }
  if (url.hostname === 'term') {
    if (decoded.length !== 1) return null;
    const [fileName] = decoded;
    if (!fileName) return null;
    return { kind: 'term', fileName };
  }
  if (url.hostname === 'term-thumb') {
    if (decoded.length !== 1) return null;
    const [fileName] = decoded;
    if (!fileName) return null;
    return { kind: 'term-thumb', fileName };
  }
  return null;
}

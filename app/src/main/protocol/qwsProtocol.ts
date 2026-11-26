/**
 * `qws://` 图片协议（R9）：只允许访问数据根下的角色图片与词条图片目录，拒绝路径穿越。
 * URL 形如：
 * - `qws://character/<角色 id>/<文件名>`
 * - `qws://term/<文件名>`
 */

import { net } from 'electron';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  DIR_CHARACTERS,
  DIR_IMAGES,
  DIR_TERMS,
  IMAGE_MIME_BY_EXTENSION,
} from '../../shared/constants';
import { fileExtension } from '../../shared/ids';
import { parseQwsUrl } from '../../shared/urls';
import type { CharacterRepository } from '../storage/characterRepo';

function notFound(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

/** 把 `qws://` URL 解析成磁盘文件路径；不合法、越界、文件不存在都返回 null。 */
export async function resolveQwsFile(
  root: string,
  characters: CharacterRepository,
  rawUrl: string,
): Promise<string | null> {
  const parsed = parseQwsUrl(rawUrl);
  if (!parsed) return null;

  let baseDir: string;
  let fileName: string;
  if (parsed.kind === 'character') {
    const folder = await characters.findFolder(parsed.characterId);
    if (!folder) return null;
    baseDir = path.resolve(root, DIR_CHARACTERS, folder, DIR_IMAGES);
    fileName = parsed.fileName;
  } else {
    baseDir = path.resolve(root, DIR_TERMS, DIR_IMAGES);
    fileName = parsed.fileName;
  }

  const target = path.resolve(baseDir, fileName);
  if (target !== path.join(baseDir, fileName)) return null;
  if (!target.startsWith(`${baseDir}${path.sep}`)) return null;

  try {
    const info = await stat(target);
    return info.isFile() ? target : null;
  } catch {
    return null;
  }
}

/** 供 `protocol.handle` 使用的请求处理函数。 */
export async function handleQwsRequest(
  root: string,
  characters: CharacterRepository,
  request: Request,
): Promise<Response> {
  const debug = Boolean(process.env.QWS_SMOKE_DIR);
  if (debug) console.log('[qws-protocol] 请求：', request.url);
  const filePath = await resolveQwsFile(root, characters, request.url);
  if (!filePath) {
    if (debug) console.log('[qws-protocol] 404：', request.url);
    return notFound();
  }
  if (debug) console.log('[qws-protocol] 文件：', filePath);

  try {
    const upstream = await net.fetch(pathToFileURL(filePath).toString());
    if (!upstream.ok) {
      if (debug) console.log('[qws-protocol] upstream 非 200：', upstream.status);
      return notFound();
    }
    const extension = fileExtension(filePath);
    const mime = IMAGE_MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
    const headers = new Headers(upstream.headers);
    headers.set('content-type', mime);
    // 文件内容哈希进了文件名，可安全长缓存
    headers.set('cache-control', 'public, max-age=31536000, immutable');
    if (debug) console.log('[qws-protocol] 200：', mime, upstream.body ? '有 body' : '无 body');
    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    if (debug) console.log('[qws-protocol] 失败：', String(error));
    return notFound();
  }
}

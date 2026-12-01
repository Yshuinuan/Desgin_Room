/**
 * `qws://` 图片协议（R9）：只允许访问数据根下的收藏品图片、词条图片与词条缩略图目录，拒绝路径穿越。
 * URL 形如：
 * - `qws://character/<收藏品 id>/<文件名>`
 * - `qws://term/<文件名>`
 * - `qws://term-thumb/<文件名>`（首次请求按需生成缩略图）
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
import { getThumbnailStore, type ThumbnailStore } from '../storage/thumbnails';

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
  if (!parsed || parsed.kind === 'term-thumb') return null;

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

/** `qws://term-thumb/<fileName>` → 缩略图缓存路径（按需生成）；只允许图片池根目录文件名。 */
export async function resolveTermThumbnailFile(
  root: string,
  rawUrl: string,
  store: ThumbnailStore = getThumbnailStore(root),
): Promise<string | null> {
  const parsed = parseQwsUrl(rawUrl);
  if (!parsed || parsed.kind !== 'term-thumb') return null;
  try {
    return await store.ensure(parsed.fileName);
  } catch {
    return null;
  }
}

async function serveFile(filePath: string, mime: string, debug: boolean): Promise<Response> {
  try {
    const upstream = await net.fetch(pathToFileURL(filePath).toString());
    if (!upstream.ok) {
      if (debug) console.log('[qws-protocol] upstream 非 200：', upstream.status);
      return notFound();
    }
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

/** 供 `protocol.handle` 使用的请求处理函数。 */
export async function handleQwsRequest(
  root: string,
  characters: CharacterRepository,
  request: Request,
): Promise<Response> {
  const debug = Boolean(process.env.QWS_SMOKE_DIR);
  if (debug) console.log('[qws-protocol] 请求：', request.url);

  const parsed = parseQwsUrl(request.url);
  if (parsed?.kind === 'term-thumb') {
    let thumbPath: string | null = null;
    try {
      thumbPath = await getThumbnailStore(root).ensure(parsed.fileName);
    } catch {
      thumbPath = null;
    }
    if (!thumbPath) {
      if (debug) console.log('[qws-protocol] 缩略图 404：', request.url);
      return notFound();
    }
    if (debug) console.log('[qws-protocol] 缩略图文件：', thumbPath);
    return serveFile(thumbPath, 'image/jpeg', debug);
  }

  const filePath = await resolveQwsFile(root, characters, request.url);
  if (!filePath) {
    if (debug) console.log('[qws-protocol] 404：', request.url);
    return notFound();
  }
  if (debug) console.log('[qws-protocol] 文件：', filePath);
  const extension = fileExtension(filePath);
  const mime = IMAGE_MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
  return serveFile(filePath, mime, debug);
}

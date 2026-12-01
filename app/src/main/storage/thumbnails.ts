/**
 * 词条图库缩略图（08 §3.4）：
 * - 缓存 `词条/图片/缩略图/<fileName>.jpg`，长边 ≤320、JPEG 80。
 * - 懒生成、in-flight 去重、并发上限；缓存命中不重新解码原图。
 * - 默认编码器用 Electron `nativeImage`；PNG/JPG 实测可生成，WebP/GIF 解码为空 → null，
 *   P3d 对这些格式直接用原图。
 * - 不写词条 JSON；删除原图时由调用方删除缓存。
 */

import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import type { NativeImage } from 'electron';

import {
  DIR_IMAGES,
  DIR_TERMS,
  DIR_THUMBNAILS,
  THUMBNAIL_CONCURRENCY,
  THUMBNAIL_JPEG_QUALITY,
  THUMBNAIL_MAX_EDGE,
} from '../../shared/constants';
import { isSafeFileName } from '../../shared/urls';
import { writeBinaryFile } from './atomic';

export type ThumbnailEncoder = (imagePath: string) => Promise<Buffer | null>;

async function loadNativeImage(): Promise<typeof import('electron').nativeImage | null> {
  try {
    // 动态 import：Node 单测里 electron 包不是运行时模块，拿不到 nativeImage 就回退 null。
    const electron = await import('electron');
    const nativeImage = (electron as unknown as { nativeImage?: typeof import('electron').nativeImage })
      .nativeImage;
    return nativeImage ?? null;
  } catch {
    return null;
  }
}

/** 默认编码器：nativeImage 解码 → 等比缩到长边 320 → JPEG 80。 */
export async function encodeWithNativeImage(imagePath: string): Promise<Buffer | null> {
  const nativeImage = await loadNativeImage();
  if (!nativeImage) return null;
  try {
    const image = nativeImage.createFromPath(imagePath);
    if (image.isEmpty()) return null;
    const size = image.getSize();
    if (!size.width || !size.height) return null;
    const longest = Math.max(size.width, size.height);
    const scale = Math.min(1, THUMBNAIL_MAX_EDGE / longest);
    const resized: NativeImage =
      scale < 1
        ? image.resize({
            width: Math.max(1, Math.round(size.width * scale)),
            height: Math.max(1, Math.round(size.height * scale)),
            quality: 'good',
          })
        : image;
    const jpeg = resized.toJPEG(THUMBNAIL_JPEG_QUALITY);
    return jpeg.length > 0 ? jpeg : null;
  } catch {
    return null;
  }
}

export class ThumbnailStore {
  readonly imagesDir: string;
  readonly thumbnailsDir: string;
  private readonly encoder: ThumbnailEncoder;
  private readonly inflight = new Map<string, Promise<string | null>>();
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(root: string, encoder: ThumbnailEncoder = encodeWithNativeImage) {
    this.imagesDir = path.join(root, DIR_TERMS, DIR_IMAGES);
    this.thumbnailsDir = path.join(this.imagesDir, DIR_THUMBNAILS);
    this.encoder = encoder;
  }

  /** 缩略图缓存路径（不保证存在）。 */
  thumbnailPath(fileName: string): string | null {
    if (!isSafeFileName(fileName)) return null;
    return path.join(this.thumbnailsDir, `${fileName}.jpg`);
  }

  /** 按需生成/命中缓存；原图缺失或生成失败返回 null。 */
  async ensure(fileName: string): Promise<string | null> {
    if (!isSafeFileName(fileName)) return null;
    const existing = this.inflight.get(fileName);
    if (existing) return existing;
    const task = this.ensureInternal(fileName).finally(() => {
      if (this.inflight.get(fileName) === task) this.inflight.delete(fileName);
    });
    this.inflight.set(fileName, task);
    return task;
  }

  /** 删除单张缩略图缓存；不存在不报错。 */
  async remove(fileName: string): Promise<void> {
    const thumbPath = this.thumbnailPath(fileName);
    if (!thumbPath) return;
    await rm(thumbPath, { force: true });
  }

  async removeMany(fileNames: readonly string[]): Promise<void> {
    for (const fileName of fileNames) await this.remove(fileName);
  }

  private async ensureInternal(fileName: string): Promise<string | null> {
    const imagePath = path.join(this.imagesDir, fileName);
    let imageInfo;
    try {
      imageInfo = await stat(imagePath);
    } catch {
      return null;
    }
    if (!imageInfo.isFile()) return null;

    const thumbPath = this.thumbnailPath(fileName);
    if (!thumbPath) return null;
    try {
      const cached = await stat(thumbPath);
      if (cached.isFile() && cached.size > 0) return thumbPath;
    } catch {
      /* 未缓存，继续生成 */
    }

    return this.withSlot(async () => {
      // 排队期间另一请求可能已生成；再检查一次。
      try {
        const cached = await stat(thumbPath);
        if (cached.isFile() && cached.size > 0) return thumbPath;
      } catch {
        /* 继续生成 */
      }
      const jpeg = await this.encoder(imagePath);
      if (!jpeg || jpeg.length === 0) return null;
      await mkdir(this.thumbnailsDir, { recursive: true });
      await writeBinaryFile(thumbPath, jpeg);
      return thumbPath;
    });
  }

  private async withSlot<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < THUMBNAIL_CONCURRENCY) {
      this.active += 1;
      return;
    }
    // 队列里的 waiter 由 release 直接移交名额，不再自增 active。
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) {
      next();
      return;
    }
    this.active -= 1;
  }
}

const stores = new Map<string, ThumbnailStore>();

/** 每个数据根一个实例，protocol 与 termRepo 共用同一份缓存/并发控制。 */
export function getThumbnailStore(root: string): ThumbnailStore {
  const key = path.resolve(root);
  let store = stores.get(key);
  if (!store) {
    store = new ThumbnailStore(key);
    stores.set(key, store);
  }
  return store;
}

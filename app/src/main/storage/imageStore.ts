/** 图片入库（R8）：文件名 = 清洗原名 + 内容哈希前 8 位，同名同内容复用，不覆盖。 */

import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import {
  ALLOWED_IMAGE_EXTENSIONS,
  DIR_CHARACTERS,
  DIR_IMAGES,
  DIR_TERMS,
  MAX_IMAGE_BYTES,
} from '../../shared/constants';
import { fileExtension, sanitizeFileBaseName } from '../../shared/ids';
import type { ImportTarget } from '../../shared/ipc';
import type { ImportedImage } from '../../shared/ipc';
import { characterImageUrl, termImageUrl } from '../../shared/urls';
import { fileExists, writeBinaryFile } from './atomic';
import type { CharacterRepository } from './characterRepo';
import { QwsError, errorMessage } from './errors';
import { getTermImageNameStore } from './termImageNames';

export interface ImportImageBytesPayload {
  originalName: string;
  bytes: ArrayBuffer | Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
}

export interface ImportImageOptions {
  /** 测试用；默认 20MB（R8）。 */
  maxBytes?: number;
}

function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

function toUint8Array(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

export class ImageStore {
  constructor(
    private readonly root: string,
    private readonly characters: CharacterRepository,
  ) {}

  /** 渲染层已读好字节与像素尺寸，这里负责命名、哈希与落盘。 */
  async importBytes(
    target: ImportTarget,
    payload: ImportImageBytesPayload,
    options: ImportImageOptions = {},
  ): Promise<ImportedImage> {
    const originalName = path.basename((payload?.originalName ?? '').trim());
    if (originalName.length === 0) {
      throw new QwsError('INVALID_INPUT', '图片缺少原文件名');
    }
    const extension = fileExtension(originalName);
    if (!(ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(extension)) {
      throw new QwsError(
        'UNSUPPORTED_FORMAT',
        `不支持的图片格式：.${extension || '(无扩展名)'}，只允许 png / jpg / jpeg / webp / gif`,
        { extension, allowed: [...ALLOWED_IMAGE_EXTENSIONS] },
      );
    }

    const data = toUint8Array(payload?.bytes);
    if (data.byteLength === 0) {
      throw new QwsError('INVALID_INPUT', '图片内容为空');
    }

    const imagesDir = await this.resolveImagesDir(target);
    await mkdir(imagesDir, { recursive: true });

    const hash8 = createHash('sha256').update(data).digest('hex').slice(0, 8);
    const fileName = `${sanitizeFileBaseName(stripExtension(originalName))}-${hash8}.${extension}`;
    const filePath = path.join(imagesDir, fileName);
    if (!(await fileExists(filePath))) {
      await writeBinaryFile(filePath, data);
    }

    // P0e：词条池持久化「入库文件名 → 原始文件名」；失败不能丢图。
    if (target.kind === 'term') {
      try {
        await getTermImageNameStore(this.root).setIfMissing(fileName, originalName);
      } catch (error) {
        console.warn(
          `[qws] 原始名 sidecar 写入失败（图片已保留）：${errorMessage(error)}`,
        );
      }
    }

    const byteSize = data.byteLength;
    const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
    return {
      fileName,
      originalName,
      pixelWidth: this.normalizeDimension(payload.pixelWidth),
      pixelHeight: this.normalizeDimension(payload.pixelHeight),
      byteSize,
      oversize: byteSize > maxBytes,
      url:
        target.kind === 'character'
          ? characterImageUrl(target.characterId, fileName)
          : termImageUrl(fileName),
    };
  }

  /** 目标图片目录：角色 `图片/` 或 `词条/图片/`。 */
  async resolveImagesDir(target: ImportTarget): Promise<string> {
    if (target.kind === 'character') {
      const characterId = target.characterId?.trim();
      if (!characterId) throw new QwsError('INVALID_INPUT', '缺少角色 id');
      const folder = await this.characters.findFolder(characterId);
      if (!folder) throw new QwsError('NOT_FOUND', `角色不存在：${characterId}`, { characterId });
      return path.join(this.root, DIR_CHARACTERS, folder, DIR_IMAGES);
    }
    return path.join(this.root, DIR_TERMS, DIR_IMAGES);
  }

  private normalizeDimension(value: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
    return Math.round(value);
  }
}

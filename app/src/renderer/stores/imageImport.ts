/**
 * 图片入库的渲染层助手（R8）：读字节 + 量像素尺寸，再经 IPC 交给主进程。
 * P1 的「选择文件 / 拖拽 / 粘贴」都复用这里。
 */

import { IMAGE_MIME_BY_EXTENSION } from '../../shared/constants';
import { fileExtension } from '../../shared/ids';
import type { ApiResult, ImportTarget, ImportedImage } from '../../shared/ipc';
import { getQws } from './api';

export interface ImagePixelSize {
  width: number;
  height: number;
}

function mimeOf(fileName: string): string {
  return IMAGE_MIME_BY_EXTENSION[fileExtension(fileName)] ?? 'application/octet-stream';
}

function measureWithImageElement(bytes: ArrayBuffer, mime: string): Promise<ImagePixelSize> {
  return new Promise((resolve) => {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 0, height: 0 });
    };
    image.src = url;
  });
}

/** 量像素尺寸；量不出时返回 0×0，仍然允许入库（P1 用占位框兜底）。 */
export async function measureImageSize(bytes: ArrayBuffer, mime: string): Promise<ImagePixelSize> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return size;
    } catch {
      /* 落到 <img> 方案 */
    }
  }
  return measureWithImageElement(bytes, mime);
}

/** 把一个 Blob / File 读成字节并入库。 */
export async function importImageBlob(
  target: ImportTarget,
  blob: Blob,
  originalName: string,
): Promise<ApiResult<ImportedImage>> {
  const bytes = await blob.arrayBuffer();
  const size = await measureImageSize(bytes, blob.type || mimeOf(originalName));
  return getQws().images.importImage(target, {
    originalName,
    bytes,
    pixelWidth: size.width,
    pixelHeight: size.height,
  });
}

export function importImageFile(
  target: ImportTarget,
  file: File,
): Promise<ApiResult<ImportedImage>> {
  return importImageBlob(target, file, file.name);
}

/** 通过系统文件对话框选图并逐张入库（取消返回空数组）。 */
export async function pickAndImportImages(
  target: ImportTarget,
): Promise<{ imported: ImportedImage[]; errors: string[] }> {
  const picked = await getQws().images.pick(target);
  if (!picked.ok) {
    return { imported: [], errors: [picked.error.message] };
  }
  if (picked.data.canceled) return { imported: [], errors: [] };

  const imported: ImportedImage[] = [];
  const errors: string[] = [];
  for (const file of picked.data.files) {
    const size = await measureImageSize(file.bytes, mimeOf(file.originalName));
    const result = await getQws().images.importImage(target, {
      originalName: file.originalName,
      bytes: file.bytes,
      pixelWidth: size.width,
      pixelHeight: size.height,
    });
    if (result.ok) imported.push(result.data);
    else errors.push(`${file.originalName}：${result.error.message}`);
  }
  return { imported, errors };
}

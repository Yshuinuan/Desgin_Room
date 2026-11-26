/**
 * 词条参考图入库（R5）：统一走 `terms.importImage`，不在渲染层拼文件路径。
 * 像素尺寸由渲染层量（P0 `measureImageSize`），主进程负责落盘与去重。
 */

import { ALLOWED_IMAGE_EXTENSIONS, IMAGE_MIME_BY_EXTENSION } from '../../../shared/constants';
import { fileExtension } from '../../../shared/ids';
import type { ApiResult, ImportedImage } from '../../../shared/ipc';
import { getQws, measureImageSize } from '../../stores';

const ALLOWED_EXTENSIONS: readonly string[] = ALLOWED_IMAGE_EXTENSIONS;

export function isAllowedTermImageName(fileName: string): boolean {
  return ALLOWED_EXTENSIONS.includes(fileExtension(fileName));
}

export function unsupportedImageError(fileName: string): ApiResult<ImportedImage> {
  return {
    ok: false,
    error: {
      code: 'UNSUPPORTED_FORMAT',
      message: `不支持的图片格式：${fileName}（支持 png / jpg / jpeg / webp / gif）`,
    },
  };
}

/** 原始字节 → 量尺寸 → `terms.importImage`。 */
export async function importTermImageBytes(
  originalName: string,
  bytes: ArrayBuffer,
  mime?: string,
): Promise<ApiResult<ImportedImage>> {
  if (!isAllowedTermImageName(originalName)) return unsupportedImageError(originalName);
  const extension = fileExtension(originalName);
  const measured = await measureImageSize(
    bytes,
    mime || IMAGE_MIME_BY_EXTENSION[extension] || 'application/octet-stream',
  );
  return getQws().terms.importImage({
    originalName,
    bytes,
    pixelWidth: measured.width,
    pixelHeight: measured.height,
  });
}

export interface TermImageImportOutcome {
  imported: ImportedImage[];
  errors: string[];
}

/** 系统文件选择框 → 逐张入库（取消返回空列表）。 */
export async function pickAndImportTermImages(): Promise<TermImageImportOutcome> {
  const picked = await getQws().images.pick({ kind: 'term' });
  if (!picked.ok) return { imported: [], errors: [picked.error.message] };
  if (picked.data.canceled) return { imported: [], errors: [] };

  const imported: ImportedImage[] = [];
  const errors: string[] = [];
  for (const file of picked.data.files) {
    const result = await importTermImageBytes(file.originalName, file.bytes);
    if (result.ok) imported.push(result.data);
    else errors.push(`${file.originalName}：${result.error.message}`);
  }
  return { imported, errors };
}

/** 拖拽 / 粘贴得到的 File 逐张入库。 */
export async function importTermImageFiles(files: readonly File[]): Promise<TermImageImportOutcome> {
  const imported: ImportedImage[] = [];
  const errors: string[] = [];
  for (const file of files) {
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch (error) {
      errors.push(`${file.name}：${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    const result = await importTermImageBytes(file.name, bytes, file.type);
    if (result.ok) imported.push(result.data);
    else errors.push(`${file.name}：${result.error.message}`);
  }
  return { imported, errors };
}

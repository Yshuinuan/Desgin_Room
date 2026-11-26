/** 导出写文件能力（R 7.1、01 §10.7）：P5 生成 Markdown，这里负责落盘与复制图片资源。 */

import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { DIR_CHARACTERS, DIR_IMAGES, EXPORT_ASSETS_DIR } from '../../shared/constants';
import type { WriteReportInput, WriteReportResult } from '../../shared/ipc';
import { isSafeFileName } from '../../shared/urls';
import { writeTextFile } from './atomic';
import type { CharacterRepository } from './characterRepo';
import { QwsError } from './errors';

export async function writeReportExport(
  root: string,
  characters: CharacterRepository,
  input: WriteReportInput,
): Promise<WriteReportResult> {
  const directory = (input?.directory ?? '').trim();
  if (directory.length === 0) throw new QwsError('INVALID_INPUT', '未选择导出目录');
  const markdown = input?.markdown;
  if (typeof markdown !== 'string') throw new QwsError('INVALID_INPUT', '导出内容为空');

  let fileName = (input.fileName ?? '').trim();
  if (!fileName) throw new QwsError('INVALID_INPUT', '缺少导出文件名');
  if (!fileName.toLowerCase().endsWith('.md')) fileName = `${fileName}.md`;
  if (!isSafeFileName(fileName)) {
    throw new QwsError('INVALID_INPUT', `导出文件名不合法：${fileName}`, { fileName });
  }

  const targetDir = path.resolve(directory);
  const outputPath = path.resolve(targetDir, fileName);
  if (path.dirname(outputPath) !== targetDir) {
    throw new QwsError('INVALID_INPUT', '导出文件名不能包含目录');
  }

  const folder = await characters.findFolder(input.characterId);
  if (!folder) {
    throw new QwsError('NOT_FOUND', `角色不存在：${input.characterId}`, {
      characterId: input.characterId,
    });
  }
  const sourceDir = path.join(root, DIR_CHARACTERS, folder, DIR_IMAGES);
  const assetsDir = path.join(targetDir, EXPORT_ASSETS_DIR);
  await mkdir(assetsDir, { recursive: true });

  const missingImages: string[] = [];
  let imageCount = 0;
  for (const image of input.images ?? []) {
    const sourceName = image?.fileName;
    const exportName = image?.exportName;
    if (!sourceName || !exportName || !isSafeFileName(exportName)) {
      missingImages.push(sourceName ?? '(未知图片)');
      continue;
    }
    try {
      await copyFile(path.join(sourceDir, sourceName), path.join(assetsDir, exportName));
      imageCount += 1;
    } catch {
      // 图片缺失不中断导出（01 §13）：报告里由 P5 留占位文字。
      missingImages.push(sourceName);
    }
  }

  await writeTextFile(outputPath, markdown.endsWith('\n') ? markdown : `${markdown}\n`);
  return { path: outputPath, imageCount, missingImages };
}

/** id 生成、文件名字符串清洗与时间戳格式化。主进程、种子脚本、渲染层共用。 */

import { MAX_FILE_NAME_LENGTH } from './constants';

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * 生成一个短 id（默认 12 位 base36 字符）。
 * Node 与浏览器都有全局 `crypto.getRandomValues`，不需要额外依赖。
 */
export function createId(length = 12): string {
  const size = Math.max(4, Math.floor(length));
  const values = new Uint8Array(size);
  crypto.getRandomValues(values);
  let id = '';
  for (const value of values) {
    id += ID_ALPHABET[value % ID_ALPHABET.length];
  }
  return id;
}

/** 生成文件/目录名片段：去掉 Windows 非法字符与控制字符，压缩空白，最长 40 字。 */
export function sanitizeFileBaseName(raw: string, maxLength = MAX_FILE_NAME_LENGTH): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+/g, '')
    .replace(/[. ]+$/g, '');
  const chars = Array.from(cleaned);
  const limited = chars.slice(0, Math.max(1, maxLength)).join('').trim();
  return limited.length > 0 ? limited : '未命名';
}

/** 本地时间 `YYYYMMDDHHmm`，用于角色目录名（R3）。 */
export function formatTimestampMinute(date: Date = new Date()): string {
  const pad = (value: number, length = 2): string => String(value).padStart(length, '0');
  return [
    pad(date.getFullYear(), 4),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
  ].join('');
}

/** 文件名扩展名（小写，不含点）；没有扩展名返回空串。 */
export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return '';
  return fileName.slice(dot + 1).toLowerCase();
}

/** 显示用的名字：去首尾空格；空则返回「未命名」。 */
export function displayName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : '未命名';
}

/** id8：词条文件名后缀（R4）。 */
export function shortId(id: string, length = 8): string {
  return id.replace(/[^0-9a-zA-Z]/g, '').slice(0, length).padEnd(length, '0');
}

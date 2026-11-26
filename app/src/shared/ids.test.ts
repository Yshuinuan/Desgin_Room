import { describe, expect, it } from 'vitest';

import {
  createId,
  fileExtension,
  formatTimestampMinute,
  sanitizeFileBaseName,
  shortId,
} from './ids';

describe('文件名清洗', () => {
  it('去掉 Windows 非法字符、压缩空白、去掉首尾点', () => {
    expect(sanitizeFileBaseName('巫女/测试:*?')).toBe('巫女 测试');
    expect(sanitizeFileBaseName('  .hidden  ')).toBe('hidden');
    expect(sanitizeFileBaseName('设定图|正面<1>.png')).toBe('设定图 正面 1 .png');
    expect(sanitizeFileBaseName('...')).toBe('未命名');
    expect(sanitizeFileBaseName('***')).toBe('未命名');
  });

  it('最长 40 字（按字符数，不是字节数）', () => {
    expect(Array.from(sanitizeFileBaseName('很长的名字'.repeat(30)))).toHaveLength(40);
  });
});

describe('id / 时间戳 / 扩展名', () => {
  it('id 是定长小写 base36 且足够随机', () => {
    const ids = new Set(Array.from({ length: 50 }, () => createId()));
    expect(ids.size).toBe(50);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-z]{12}$/);
    }
    expect(createId(8)).toHaveLength(8);
  });

  it('本地时间戳 YYYYMMDDHHmm', () => {
    expect(formatTimestampMinute(new Date(2026, 10, 25, 9, 5))).toBe('202611250905');
    expect(formatTimestampMinute(new Date(2026, 0, 1, 0, 0))).toBe('202601010000');
  });

  it('扩展名小写；短 id 去符号并补齐', () => {
    expect(fileExtension('A.PNG')).toBe('png');
    expect(fileExtension('a.b.webp')).toBe('webp');
    expect(fileExtension('noext')).toBe('');
    expect(fileExtension('.gitignore')).toBe('');
    expect(shortId('abc-def-123456')).toBe('abcdef12');
    expect(shortId('x')).toBe('x0000000');
  });
});

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { IPC_CHANNELS } from '../shared/constants';

/**
 * preload 在沙箱里不能 require 本地模块，所以通道名是内联的一份字面量。
 * 这个测试防止两份清单漂移。
 */
describe('preload 通道名', () => {
  it('与 shared/constants 的 IPC_CHANNELS 完全一致', async () => {
    const source = await readFile(path.join(process.cwd(), 'src', 'preload', 'index.ts'), 'utf8');
    const expected = new Set<string>(Object.values(IPC_CHANNELS));

    for (const channel of expected) {
      expect(source, `preload 缺少通道 ${channel}`).toContain(`'${channel}'`);
    }

    const found = new Set(
      [...source.matchAll(/'qws:[a-z-]+:[a-z-]+'/g)].map((match) => match[0].slice(1, -1)),
    );
    for (const channel of found) {
      expect(expected.has(channel), `preload 多出未定义通道 ${channel}`).toBe(true);
    }
    expect(found.size).toBe(expected.size);
  });
});

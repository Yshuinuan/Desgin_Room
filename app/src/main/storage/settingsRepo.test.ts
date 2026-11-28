import { writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AI_DEFAULTS } from '../../shared/ai';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { SettingsRepository, serviceUrl } from './settingsRepo';

let root: string;

beforeEach(async () => {
  root = await createTempRoot('qws-settings-');
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('AI 服务地址（P6b 文案收口）', () => {
  it('合法 http/https 地址归一化并去掉末尾斜杠', () => {
    expect(serviceUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(serviceUrl('http://127.0.0.1:8080/v1')).toBe('http://127.0.0.1:8080/v1');
  });

  it('非法地址统一给中文提示', () => {
    for (const input of [
      '',
      '   ',
      'not a url',
      'ftp://api.example.com',
      'https://user:pass@api.example.com',
      'https://api.example.com?x=1',
      'https://api.example.com#hash',
    ]) {
      expect(() => serviceUrl(input), input).toThrow('请输入有效的服务地址');
    }
  });
});

describe('设置迁移（06 §5.6）', () => {
  it('v2 设置升到 v3，保留 ai/key 与迁移记录；后续保存不丢迁移字段', async () => {
    const repo = new SettingsRepository(root);
    const ensured = await repo.ensure({
      at: '2026-11-29T00:00:00.000Z',
      fromSchema: 2,
      backupDir: '角色-v1备份',
      copiedCount: 1,
    });
    expect(ensured).toMatchObject({
      dataVersion: 3,
      schemaVersion: 3,
      kindsVersion: 1,
      migration: { fromSchema: 2, backupDir: '角色-v1备份', copiedCount: 1 },
    });

    const saved = await repo.save({
      ...AI_DEFAULTS,
      enabled: true,
      maxTokens: 2048,
      apiKey: 'secret-key',
    });
    expect(saved.ai.hasKey).toBe(true);
    expect(saved.migration?.backupDir).toBe('角色-v1备份');
    expect(saved.kindsVersion).toBe(1);

    const disk = await repo.disk();
    expect(disk.ai.apiKey).toBe('secret-key');
    expect(JSON.stringify(await repo.get())).not.toContain('secret-key');
  });

  it('schemaVersion 高于当前版本时拒绝读取', async () => {
    const repo = new SettingsRepository(root);
    await writeFile(
      repo.path,
      JSON.stringify({ dataVersion: 9, schemaVersion: 9, createdAt: new Date().toISOString() }),
      'utf8',
    );
    await expect(repo.get()).rejects.toThrow('高于当前支持');
  });
});

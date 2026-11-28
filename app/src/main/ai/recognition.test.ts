import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AI_DEFAULTS } from '../../shared/ai';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
import { ensureDataRoot } from '../storage/dataRoot';
import { QwsService } from '../storage/service';
import { Recognizer } from './recognition';
import { parseLabels } from './labels';

const label = { name: '灯笼袖', type: 'garmentPart', bbox: [0.1, 0.2, 0.1, 0.4], confidence: 0.9 };
const jpeg = 'data:image/jpeg;base64,ZmFrZQ==';
const secret = 'mock-secret-for-authorization';
const reply = (content = JSON.stringify({ labels: [label] }), finish_reason = 'stop') =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });

describe('AI 识图仓库', () => {
  let root: string, id: string, file: string, cache: string;
  let service: QwsService, recognizer: Recognizer;
  const fetchMock = vi.fn<typeof fetch>();
  const recognize = (refresh = false) => recognizer.run(id, 'ref', refresh);
  beforeEach(async () => {
    root = await createTempRoot();
    await writeFile(
      path.join(root, '设置.json'),
      JSON.stringify({ dataVersion: 1, schemaVersion: 1, createdAt: new Date().toISOString() }),
    );
    const ensured = await ensureDataRoot(root);
    expect(ensured.settings).toMatchObject({
      dataVersion: 3,
      schemaVersion: 3,
      kindsVersion: 1,
      ai: { enabled: false, hasKey: false },
    });
    service = new QwsService(root);
    const bundle = await service.characters.create({ name: '测试角色' });
    id = bundle.meta.id;
    const dir = path.join(service.characters.directory, (await service.characters.findFolder(id))!);
    file = path.join(dir, '图片', '图.png');
    cache = path.join(dir, '识图', '图.png.json');
    await writeFile(file, 'fixture');
    bundle.doc.elements.push({
      id: 'ref',
      type: 'image',
      fileName: '图.png',
      originalName: '图.png',
      x: 12,
      y: 24,
      width: 400,
      height: 300,
      pixelWidth: 400,
      pixelHeight: 300,
      z: 1,
      byteSize: 7,
    });
    await service.characters.save(id, bundle);
    recognizer = new Recognizer(service, async () => jpeg);
    vi.stubGlobal(
      'fetch',
      fetchMock.mockReset().mockImplementation(async () => reply()),
    );
    await expect(recognize()).rejects.toThrow('启用');
    expect(fetchMock).not.toHaveBeenCalled();
    const saved = await service.settings.save({ ...AI_DEFAULTS, enabled: true, apiKey: secret });
    expect(saved.ai.hasKey).toBe(true);
    expect(JSON.stringify(saved)).not.toContain(secret);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await removeTempRoot(root);
  });
  it('按品类取提示词、缓存键含 kindId、设置隐私', async () => {
    const result = await recognize();
    expect(result.kindId).toBe('character');
    expect(result.cached).toBe(false);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: 'deepseek-flash',
      max_tokens: 1024,
      thinking: { type: 'disabled' },
      response_format: { type: 'json_object' },
    });
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].content[0].type).toBe('text');
    expect(body.messages[0].content[0].text).toContain('garmentPart');
    expect(body.messages[0].content[0].text).toContain('只输出 JSON');
    expect(body.messages[0].content[1]).toMatchObject({
      type: 'image_url',
      image_url: { detail: 'original', url: jpeg },
    });

    const saved = JSON.parse(await readFile(cache, 'utf8'));
    expect(saved).toMatchObject({
      kindId: 'character',
      promptVersion: 1,
      model: 'deepseek-flash',
      imageFileName: '图.png',
    });
    expect(saved.key).toMatch(/^[0-9a-f]{64}$/);
    expect(await readFile(cache, 'utf8')).not.toContain(jpeg);
    await service.settings.save({ ...AI_DEFAULTS, enabled: true, apiKey: '' });
    expect((await service.settings.disk()).ai.apiKey).toBe(secret);
    expect(JSON.stringify(await service.settings.get())).not.toContain(secret);
    await service.settings.save({ ...AI_DEFAULTS, enabled: true, clearKey: true });
    expect((await recognize()).cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('图片、模型、地址触发缓存失效；改提示词按品类失效；旧 promptVersion 设置不再生效', async () => {
    await recognize();
    await writeFile(file, 'new image');
    expect((await recognize()).cached).toBe(false);
    for (const change of [
      { model: 'next' },
      { baseUrl: 'http://localhost:11434', sendProviderExtras: false },
    ]) {
      const settings = await service.settings.disk();
      Object.assign(settings.ai, change);
      await writeFile(service.settings.path, JSON.stringify(settings));
      expect((await recognize()).cached).toBe(false);
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // 设置里的全局 promptVersion 只保留兼容，不再影响识别缓存。
    const settings = await service.settings.disk();
    settings.ai.promptVersion = 99;
    await writeFile(service.settings.path, JSON.stringify(settings));
    expect((await recognize()).cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // 改 character 提示词 → 自动 +1，只失效 character。
    const character = await service.kinds.get('character');
    const updated = await service.kinds.update({
      id: 'character',
      aiPrompt: `${character?.aiPrompt ?? ''} 补充一句。`,
    });
    expect(updated.promptVersion).toBe((character?.promptVersion ?? 1) + 1);
    expect((await recognize()).cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    // 改 scene 提示词不影响 character 缓存。
    const scene = await service.kinds.get('scene');
    await service.kinds.update({
      id: 'scene',
      aiPrompt: `${scene?.aiPrompt ?? ''} 场景补充。`,
    });
    expect((await recognize()).cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    const body = JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body));
    expect(body.thinking).toBeUndefined();
    expect(body.response_format).toBeUndefined();
    expect(body.messages[0].content[1].image_url.detail).toBeUndefined();
  });

  it('旧缓存（键不含 kindId）不命中并重新识别，不删除旧文件', async () => {
    await recognize();
    const cachePathBefore = await readFile(cache, 'utf8');
    // 模拟 v2 缓存：把 key 换回旧四要素，其他字段保留。
    const v2 = JSON.parse(cachePathBefore);
    v2.key = 'legacy-cache-key-without-kind';
    await writeFile(cache, JSON.stringify(v2), 'utf8');

    expect((await recognize()).cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const migrated = JSON.parse(await readFile(cache, 'utf8'));
    expect(migrated.kindId).toBe('character');
    expect(migrated.key).not.toBe('legacy-cache-key-without-kind');
  });
  it('场景品类使用场景提示词与 scene termKinds，缓存按 kindId 隔离', async () => {
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(
      reply(JSON.stringify({ labels: [{ ...label, type: 'scene.lighting', name: '窗光' }] })),
    );
    const sceneBundle = await service.characters.create({ name: '场景测试', kindId: 'scene' });
    const sceneId = sceneBundle.meta.id;
    const sceneFolder = (await service.characters.findFolder(sceneId))!;
    const sceneDir = path.join(service.characters.directory, sceneFolder);
    await writeFile(path.join(sceneDir, '图片', '场景.png'), 'scene-fixture');
    sceneBundle.doc.elements.push({
      id: 'scene-ref',
      type: 'image',
      fileName: '场景.png',
      originalName: '场景.png',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      pixelWidth: 100,
      pixelHeight: 100,
      z: 1,
      byteSize: 13,
    });
    await service.characters.save(sceneId, sceneBundle);

    const result = await recognizer.run(sceneId, 'scene-ref', false);
    expect(result.kindId).toBe('scene');
    expect(result.labels[0]?.type).toBe('scene.lighting');
    const body = JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body));
    expect(body.messages[0].content[0].text).toContain('scene.structure');
    expect(body.messages[0].content[0].text).toContain('建筑构件');
    const cache = path.join(sceneDir, '识图', '场景.png.json');
    expect(JSON.parse(await readFile(cache, 'utf8'))).toMatchObject({ kindId: 'scene' });
  });

  it('成功结果与坏 JSON 的诊断均清除服务端回显的凭据', async () => {
    const logging = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
    ];
    try {
      fetchMock.mockResolvedValueOnce(
        reply(JSON.stringify({ labels: [{ ...label, note: secret }] })),
      );
      expect(JSON.stringify(await recognize())).not.toContain(secret);
      expect(await readFile(cache, 'utf8')).not.toContain(secret);
      fetchMock.mockResolvedValueOnce(reply('unexpected ' + secret));
      const failure = await recognize(true).catch((error: Error) => error.message);
      expect(failure).toContain('[隐藏]');
      expect(failure).not.toContain(secret);
      expect(JSON.stringify(logging.map((spy) => spy.mock.calls))).not.toContain(secret);
    } finally {
      logging.forEach((spy) => spy.mockRestore());
    }
  });

  it('同键的损坏缓存可在点击识别后恢复', async () => {
    await recognize();
    const damaged = JSON.parse(await readFile(cache, 'utf8'));
    await writeFile(cache, JSON.stringify({ ...damaged, labels: null }));
    expect((await recognize()).cached).toBe(false);
    expect((await recognize()).cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 429, 404, 400])('HTTP %i 保留已有缓存且不重试', async (status) => {
    await recognize();
    const previous = await readFile(cache, 'utf8');
    fetchMock.mockResolvedValueOnce(new Response(null, { status }));
    await expect(recognize(true)).rejects.toThrow();
    expect(await readFile(cache, 'utf8')).toBe(previous);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['length', '{}', '截断'],
    ['stop', 'bad', 'JSON'],
    ['stop', '{}', 'labels'],
    ['stop', '{"labels":[]}', '可用'],
  ])('无效输出 %s %s', async (reason, content, message) => {
    fetchMock.mockResolvedValueOnce(reply(content, reason));
    await expect(recognize()).rejects.toThrow(message);
    await expect(stat(cache)).rejects.toThrow();
  });
  it.each(['取消', '删除角色', '删图', '超时'])('迟到的成功响应不能提交：%s', async (mode) => {
    if (mode === '超时') {
      const settings = await service.settings.disk();
      settings.ai.timeoutMs = 10;
      await writeFile(service.settings.path, JSON.stringify(settings));
    }
    let release!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = recognize();
    await vi.waitFor(() => expect(release).toBeDefined());
    if (mode === '取消') recognizer.cancel(id, 'ref');
    if (mode === '删除角色') await service.characters.remove(id);
    if (mode === '删图') {
      const bundle = await service.characters.load(id);
      bundle.doc.elements = [];
      await service.characters.save(id, bundle);
    }
    if (mode === '超时') await new Promise((resolve) => setTimeout(resolve, 30));
    release(reply());
    await expect(pending).rejects.toThrow();
    await expect(stat(cache)).rejects.toThrow();
    if (mode === '删除角色')
      await expect(stat(path.dirname(path.dirname(cache)))).rejects.toThrow();
  });
});
it('左右同名、越界裁剪、排序截取与丢弃计数', () => {
  const labels = [
    label,
    { ...label, bbox: [0.9, 0.2, 0.12, 0.4], confidence: 2, type: 'unknown' },
    { ...label, bbox: [5, 0, 1, 1] },
    { ...label, name: '  ' },
    { ...label, confidence: 0.1 },
  ];
  const parsed = parseLabels(JSON.stringify({ labels }), 30);
  expect(parsed.dropped).toBe(3);
  expect(parsed.labels.map((l) => l.name)).toEqual(['灯笼袖', '灯笼袖']);
  expect(parsed.labels[0]).toMatchObject({ type: 'other', confidence: 1, note: '' });
  expect(parsed.labels[0].bbox[2]).toBeCloseTo(0.1);
  expect(parseLabels(JSON.stringify({ labels }), 1).limited).toBe(1);
});

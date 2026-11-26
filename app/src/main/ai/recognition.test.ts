import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AI_DEFAULTS } from '../../shared/ai';
import { createTempRoot, removeTempRoot } from '../../test-utils/tempRoot';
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
    service = new QwsService(root);
    await writeFile(
      service.settings.path,
      JSON.stringify({ dataVersion: 1, schemaVersion: 1, createdAt: new Date().toISOString() }),
    );
    const migrated = await service.settings.ensure();
    expect(migrated).toMatchObject({ schemaVersion: 2, ai: { enabled: false, hasKey: false } });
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
  it('报文、缓存与设置隐私', async () => {
    await recognize();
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
    expect(body.messages[0]).toMatchObject({
      role: 'user',
      content: [
        { type: 'text' },
        { type: 'image_url', image_url: { detail: 'original', url: jpeg } },
      ],
    });
    expect(await readFile(cache, 'utf8')).not.toContain(jpeg);
    await service.settings.save({ ...AI_DEFAULTS, enabled: true, apiKey: '' });
    expect((await service.settings.disk()).ai.apiKey).toBe(secret);
    expect(JSON.stringify(await service.settings.get())).not.toContain(secret);
    await service.settings.save({ ...AI_DEFAULTS, enabled: true, clearKey: true });
    expect((await recognize()).cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('图片、模型、版本、地址独立触发缓存失效，扩展参数可关闭', async () => {
    await recognize();
    await writeFile(file, 'new image');
    expect((await recognize()).cached).toBe(false);
    for (const change of [
      { model: 'next' },
      { promptVersion: 2 },
      { baseUrl: 'http://localhost:11434', sendProviderExtras: false },
    ]) {
      const settings = await service.settings.disk();
      Object.assign(settings.ai, change);
      await writeFile(service.settings.path, JSON.stringify(settings));
      expect((await recognize()).cached).toBe(false);
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const body = JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body));
    expect(body.thinking).toBeUndefined();
    expect(body.response_format).toBeUndefined();
    expect(body.messages[0].content[1].image_url.detail).toBeUndefined();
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

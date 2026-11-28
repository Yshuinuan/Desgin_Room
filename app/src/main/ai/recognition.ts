import { createHash, randomUUID } from 'node:crypto';
import { renameSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { AiSettings, Recognition } from '../../shared/ai';
import { DIR_IMAGES, LEGACY_TERM_KIND_IDS } from '../../shared/constants';
import { resolveKindPrompt } from '../../shared/kinds';
import { isSafeFileName } from '../../shared/urls';
import type { QwsService } from '../storage/service';
import { serviceUrl } from '../storage/settingsRepo';
import { parseLabels } from './labels';

type Encoder = (data: Buffer, edge: number, signal: AbortSignal) => Promise<string>;
const httpErrors: Record<number, string> = {
  400: '接口参数错误，可尝试关闭发送扩展参数',
  401: 'key 无效或没有权限',
  403: 'key 无效或没有权限',
  404: '接口地址或模型名不对',
  429: '被限流了，过一会儿再试',
};

async function requestLabels(
  ai: AiSettings & { apiKey: string },
  url: string,
  signal: AbortSignal,
  prompt: string,
  allowedTypes: ReadonlySet<string>,
) {
  const extras = ai.sendProviderExtras;
  const image = { url, ...(extras && { detail: ai.imageDetail }) };
  let response;
  try {
    response = await fetch(serviceUrl(ai.baseUrl) + '/chat/completions', {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { Authorization: 'Bearer ' + ai.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ai.model,
        max_tokens: ai.maxTokens,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: image },
            ],
          },
        ],
        ...(extras && {
          ...(ai.thinkingDisabled && { thinking: { type: 'disabled' } }),
          response_format: { type: 'json_object' },
        }),
      }),
    });
  } catch {
    throw Error('连不上接口');
  }
  if (!response.ok) throw Error(httpErrors[response.status] ?? '服务异常 HTTP ' + response.status);
  let choice;
  try {
    const reply = (await response.json()) as {
      choices?: { finish_reason?: string; message?: { content?: unknown } }[];
    };
    choice = reply?.choices?.[0];
  } catch {
    throw Error('服务响应不是 JSON');
  }
  if (choice?.finish_reason === 'length') throw Error('结果被截断，请提高 max_tokens');
  const content = choice?.message?.content;
  if (typeof content !== 'string') throw Error('缺少模型输出');
  // Sanitize echoes before generating diagnostic excerpts or persisting model text.
  const redact = (value: string) => value.replaceAll(url, '[图片]').replaceAll(ai.apiKey, '[隐藏]');
  return parseLabels(content, ai.maxLabels, redact, allowedTypes);
}

export class Recognizer {
  private active = new Map<string, AbortController>();
  constructor(
    private service: QwsService,
    private encode: Encoder,
  ) {}

  cancel(id: string, element?: string) {
    for (const [key, controller] of this.active) {
      const [role, target] = JSON.parse(key);
      if (role === id && (!element || element === target)) controller.abort();
    }
  }

  async run(id: string, element: string, refresh: boolean): Promise<Recognition> {
    this.cancel(id, element);
    const key = JSON.stringify([id, element]);
    const controller = new AbortController();
    this.active.set(key, controller);
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    try {
      const { ai } = await this.service.settings.disk();
      if (!ai.enabled) throw Error('请先启用 AI 识图');
      const repo = this.service.characters;
      const folder = await repo.findFolder(id);
      const bundle = await repo.load(id);
      const kindId = bundle.meta.kindId ?? 'character';
      const kind = await this.service.kinds.get(kindId);
      const target = bundle.doc.elements.find((e) => e.id === element);
      if (!folder || !kind || target?.type !== 'image' || !isSafeFileName(target.fileName))
        throw Error('目标图片不存在');
      const dir = path.join(repo.directory, folder);
      const bytes = await readFile(path.join(dir, DIR_IMAGES, target.fileName));
      const baseUrl = serviceUrl(ai.baseUrl);
      const imageSha256 = createHash('sha256').update(bytes).digest('hex');
      const prompt = resolveKindPrompt(kind);
      const promptVersion = kind.promptVersion;
      const allowedTypes = new Set<string>([
        ...LEGACY_TERM_KIND_IDS,
        ...kind.termKinds.map((option) => option.id),
      ]);
      // v3：缓存键加 kindId（06 §7、05 §10），promptVersion 按品类取；旧缓存不含 kindId → 不命中、不删除。
      const cacheKey = createHash('sha256')
        .update(JSON.stringify([kindId, imageSha256, ai.model, promptVersion, baseUrl]))
        .digest('hex');
      const cacheDir = path.join(dir, '识图');
      const cache = path.join(cacheDir, target.fileName + '.json');
      signal.throwIfAborted();
      const previewUrl = await this.encode(bytes, ai.maxImageEdge, signal);
      signal.throwIfAborted();
      if (!refresh) {
        try {
          const saved = JSON.parse(await readFile(cache, 'utf8'));
          if (
            saved?.key === cacheKey &&
            typeof saved.createdAt === 'string' &&
            Number.isFinite(Date.parse(saved.createdAt)) &&
            Number.isSafeInteger(saved.dropped) &&
            Number.isSafeInteger(saved.limited)
          ) {
            const parsed = parseLabels(
              JSON.stringify({ labels: saved.labels }),
              ai.maxLabels,
              undefined,
              allowedTypes,
            );
            signal.throwIfAborted();
            return {
              ...parsed,
              previewUrl,
              kindId,
              dropped: saved.dropped,
              limited: saved.limited,
              at: saved.createdAt,
              model: ai.model,
              cached: true,
            };
          }
        } catch {
          /* A missing or damaged cache can be replaced by an explicit request. */
        }
      }
      signal.throwIfAborted();
      if (!ai.apiKey) throw Error('请先设置 API key');
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, ai.timeoutMs);
      const parsed = await requestLabels(ai, previewUrl, signal, prompt, allowedTypes);
      signal.throwIfAborted();
      const at = new Date().toISOString();
      const record = {
        key: cacheKey,
        kindId,
        model: ai.model,
        baseUrl,
        promptVersion,
        imageFileName: target.fileName,
        imageSha256,
        createdAt: at,
        ...parsed,
      };
      // Non-recursive creation cannot resurrect a role deleted during recognition.
      await mkdir(cacheDir).catch((e) => {
        if (e.code !== 'EEXIST') throw e;
      });
      const temp = path.join(cacheDir, randomUUID() + '.tmp');
      try {
        await writeFile(temp, JSON.stringify(record), { flag: 'wx', flush: true });
        const latest = (await repo.load(id)).doc.elements.find((e) => e.id === element);
        if (latest?.type !== 'image' || latest.fileName !== target.fileName)
          throw Error('目标图片已改变');
        signal.throwIfAborted();
        renameSync(temp, cache);
      } finally {
        await rm(temp, { force: true });
      }
      return { ...parsed, previewUrl, kindId, model: ai.model, at, cached: false };
    } catch (error) {
      if (signal.aborted) throw Error(timedOut ? '请求超时' : '识别已取消');
      throw error;
    } finally {
      clearTimeout(timer);
      if (this.active.get(key) === controller) this.active.delete(key);
    }
  }
}

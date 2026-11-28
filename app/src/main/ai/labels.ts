import { LEGACY_TERM_KIND_IDS } from '../../shared/constants';
import type { Label } from '../../shared/ai';

/** 兼容旧调用方的默认类型白名单（旧六值）。 */
export const LEGACY_LABEL_TYPES = new Set<string>(LEGACY_TERM_KIND_IDS);

/** 旧版固定提示词；v3 起识别按品类取提示词，这里只作为历史导出保留。 */
export const PROMPT =
  '分析这张图片，只返回 JSON，禁止 Markdown 或解释。结构 {"labels":[{"name":"通用词","type":"garmentPart","bbox":[0,0,0.1,0.1],"note":"简短说明","confidence":0.5}]}。名字不要带角色名、她的或这个。type 仅 garmentPart/outfitSet/action/material/pattern/other。bbox 相对整图，左上角原点，依次为 x,y,宽,高，均归一化到 0–1。标 5–20 条，细节少时只给 5 条。只标服装、动作、材质、纹样，忽略背景。不确定时降低置信度。左右异位可分别标。';

export function parseLabels(
  content: string,
  limit: number,
  redact = (value: string) => value,
  allowedTypes: ReadonlySet<string> = LEGACY_LABEL_TYPES,
) {
  let raw;
  try {
    raw = JSON.parse(content);
  } catch (error) {
    const message = error instanceof SyntaxError ? error.message : '';
    const position = message.match(/at position (\d+)/);
    if (
      /^\s*\{/.test(content) &&
      (/end of JSON|end of data/i.test(message) || Number(position?.[1]) === content.length)
    )
      throw Error('结果被截断，请提高 max_tokens');
    throw Error('无效 JSON：' + redact(content).slice(0, 300));
  }
  if (!Array.isArray(raw?.labels)) throw Error('缺少 labels：' + redact(content).slice(0, 300));
  const unique = new Map<string, Label>();
  for (const item of raw.labels) {
    const name = typeof item?.name === 'string' ? redact(item.name.trim()) : '';
    if (
      !name ||
      name.length > 40 ||
      !Array.isArray(item.bbox) ||
      item.bbox.length !== 4 ||
      !item.bbox.every(Number.isFinite)
    )
      continue;
    const [x, y, w, h] = item.bbox;
    if (x < 0 || y < 0 || x >= 1 || y >= 1 || w <= 0 || h <= 0 || x + w > 1.02 || y + h > 1.02)
      continue;
    const bbox: Label['bbox'] = [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)];
    const key = JSON.stringify([name.normalize('NFKC').toLowerCase(), bbox]);
    const confidence = Number.isFinite(item.confidence)
      ? Math.max(0, Math.min(1, item.confidence))
      : 0.5;
    if ((unique.get(key)?.confidence ?? -1) >= confidence) continue;
    unique.set(key, {
      name,
      bbox,
      confidence,
      type:
        typeof item.type === 'string' && allowedTypes.has(item.type) ? item.type : 'other',
      note: typeof item.note === 'string' ? redact(item.note) : '',
    });
  }
  if (!unique.size) throw Error('没得到可用结果');
  return {
    labels: [...unique.values()].sort((a, b) => b.confidence - a.confidence).slice(0, limit),
    dropped: raw.labels.length - unique.size,
    limited: Math.max(0, unique.size - limit),
  };
}

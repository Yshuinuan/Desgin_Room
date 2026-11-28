/**
 * 全局搜索的数据加载与缓存（R5、R10）。
 *
 * - 打开搜索时加载全部角色文档 + 全部词条（角色逐个 `characters.load`，并发 6）；
 * - 结果最多缓存 10 秒，数据变更后由首页调用 `invalidateSearchCache()` 立即失效；
 * - 单个角色读坏不阻塞整体（记入 failures），词条库读坏降级为只搜角色（记入 warnings）。
 */

import type { KindConfig, TermWithStats } from '../../../shared/types';
import { getQws, unwrap } from '../../stores';
import {
  createSearchIndex,
  type SearchCharacterEntry,
  type SearchCharacterFailure,
  type SearchIndex,
} from './searchModel';

export const SEARCH_CACHE_TTL_MS = 10_000;

const LOAD_CONCURRENCY = 6;

interface CacheEntry {
  at: number;
  index: SearchIndex;
}

let cache: CacheEntry | null = null;
let inflight: Promise<SearchIndex> | null = null;

export interface SearchLoadResult {
  index: SearchIndex;
  fromCache: boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 小并发池：按顺序取任务，最多 `limit` 个在跑。 */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  };
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

type LoadedCharacter =
  | { entry: SearchCharacterEntry; failure?: undefined }
  | { entry?: undefined; failure: SearchCharacterFailure };

async function buildIndex(): Promise<SearchIndex> {
  const summaries = unwrap(await getQws().characters.list());

  const loaded = await mapLimit(summaries, LOAD_CONCURRENCY, async (summary): Promise<LoadedCharacter> => {
    try {
      const bundle = unwrap(await getQws().characters.load(summary.id));
      return { entry: { meta: bundle.meta, doc: bundle.doc } };
    } catch (error) {
      return {
        failure: { characterId: summary.id, name: summary.name, message: messageOf(error) },
      };
    }
  });

  const characters: SearchCharacterEntry[] = [];
  const failures: SearchCharacterFailure[] = [];
  for (const item of loaded) {
    if (item.entry) characters.push(item.entry);
    if (item.failure) failures.push(item.failure);
  }

  const warnings: string[] = [];
  if (failures.length > 0) {
    const names = failures.map((failure) => failure.name ?? failure.characterId ?? '未知收藏品');
    warnings.push(`有 ${failures.length} 个收藏品读取失败，未纳入搜索：${names.join('、')}`);
  }

  // 品类配置用于显示品类名 / 词条类型；缺失时用内置默认名兜底，不阻塞搜索。
  let kinds: KindConfig[] = [];
  const kindsApi = getQws().kinds;
  if (kindsApi) {
    try {
      kinds = unwrap(await kindsApi.list());
    } catch (error) {
      warnings.push(`品类配置读取失败，结果按默认品类名显示：${messageOf(error)}`);
    }
  }

  let terms: TermWithStats[] = [];
  try {
    terms = unwrap(await getQws().terms.list());
  } catch (error) {
    warnings.push(`词条读取失败，本次只搜索收藏品与画布：${messageOf(error)}`);
  }

  const index = createSearchIndex({ characters, terms, kinds, failures, warnings });
  cache = { at: Date.now(), index };
  return index;
}

/** 取搜索索引：10 秒内直接用缓存；并发调用共用同一次加载。 */
export async function loadSearchIndex(options: { force?: boolean } = {}): Promise<SearchLoadResult> {
  if (!options.force && cache && Date.now() - cache.at < SEARCH_CACHE_TTL_MS) {
    return { index: cache.index, fromCache: true };
  }
  if (inflight) return { index: await inflight, fromCache: false };

  inflight = buildIndex();
  try {
    return { index: await inflight, fromCache: false };
  } finally {
    inflight = null;
  }
}

/** 新建 / 编辑 / 删除角色后立即失效，避免 10 秒内搜到已删除的角色。 */
export function invalidateSearchCache(): void {
  cache = null;
}

/** 预览新鲜缓存（没有则 null），用于打开浮层时不闪加载态。 */
export function peekSearchIndex(): SearchIndex | null {
  if (cache && Date.now() - cache.at < SEARCH_CACHE_TTL_MS) return cache.index;
  return null;
}

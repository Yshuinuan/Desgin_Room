import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Loader2, Search } from 'lucide-react';

import { characterActions, toast } from '../../stores';
import { Button, isImeEnter } from '../../ui';
import { kindNameOf } from '../../../shared/kinds';
import { readHomeTab } from '../home/homeModel';
import { loadSearchIndex, peekSearchIndex } from './searchCache';
import {
  buildSearchRoute,
  recentCharacters,
  searchIndex,
  snippetOf,
  type SearchIndex,
  type SearchResult,
  type SearchScope,
  type SearchSnippet,
} from './searchModel';
import './search.css';

export interface SearchOverlayProps {
  open: boolean;
  onOpenChange(open: boolean): void;
}

type LoadStatus = 'loading' | 'ready' | 'error';

const DEBOUNCE_MS = 200;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function SnippetText({ snippet }: { snippet: SearchSnippet }) {
  return (
    <>
      {snippet.before}
      <mark>{snippet.match}</mark>
      {snippet.after}
    </>
  );
}

/**
 * 全局搜索浮层（R5、R6、06 §6.4）：
 * - 顶栏按钮 / Ctrl+K 打开，输入框自动聚焦，Esc 关闭；
 * - 默认只搜当前首页页签的收藏品（角色 / 奇物），可切「全部搜」；词条始终全局；
 * - 打开时在内存里加载全部收藏品文档 + 词条 + 品类配置（缓存 10 秒，有加载态）；
 * - 输入防抖 200ms，每条收藏品结果显示品类与挂载路径，点击跳转前先强制落盘。
 */
export function SearchOverlay({ open, onOpenChange }: SearchOverlayProps) {
  const navigate = useNavigate();
  const storage = typeof localStorage === 'undefined' ? null : localStorage;

  const [query, setQuery] = useState('');
  const [deferred, setDeferred] = useState('');
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  /** 默认 = 当前首页页签；「全部搜」= all。 */
  const [scope, setScope] = useState<SearchScope>(() => readHomeTab(storage));

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const ensureIndex = useCallback(async (force: boolean): Promise<void> => {
    const cached = force ? null : peekSearchIndex();
    if (cached) {
      setIndex(cached);
      setStatus('ready');
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const { index: loaded } = await loadSearchIndex({ force });
      setIndex(loaded);
      setStatus('ready');
    } catch (caught) {
      setError(errorMessage(caught));
      setStatus('error');
    }
  }, []);

  // 打开：重置输入与范围（默认当前页签）、聚焦、按缓存 / 10 秒 TTL 加载。
  useEffect(() => {
    if (!open) {
      setQuery('');
      setDeferred('');
      setActiveIndex(0);
      return;
    }
    setScope(readHomeTab(typeof localStorage === 'undefined' ? null : localStorage));
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    void ensureIndex(false);
    return () => window.clearTimeout(timer);
  }, [open, ensureIndex]);

  // 200ms 防抖（R5），避免每敲一个字都重算。
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setDeferred(query);
      setActiveIndex(0);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  // Ctrl+K（或 Cmd+K）打开 / 聚焦；Esc 关闭。TopBar 是 P0 的，这里自带全局快捷键。
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (open) {
          inputRef.current?.focus();
          inputRef.current?.select();
        } else {
          onOpenChange(true);
        }
        return;
      }
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onOpenChange]);

  const groups = useMemo(
    () => (index ? searchIndex(index, deferred, { scope }) : []),
    [index, deferred, scope],
  );
  const flat = useMemo(() => groups.flatMap((group) => group.results), [groups]);
  const recent = useMemo(
    () => (index ? recentCharacters(index, 8, scope) : []),
    [index, scope],
  );
  const indexById = useMemo(() => new Map(flat.map((result, i) => [result.id, i])), [flat]);
  const tabScope = readHomeTab(storage);

  useEffect(() => {
    setActiveIndex((previous) => (previous < flat.length ? previous : 0));
  }, [flat.length]);

  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>('.is-active');
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, groups]);

  const jumpTo = useCallback(
    async (route: string): Promise<void> => {
      // R6：跳转前先落盘；失败提示并中止，不丢当前修改。
      const saved = await characterActions.forceSave();
      if (!saved) {
        toast('当前角色保存失败，已取消跳转；请先在状态条重试保存。', 'error', 6000);
        return;
      }
      onOpenChange(false);
      navigate(route);
    },
    [navigate, onOpenChange],
  );

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isImeEnter(event)) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (flat.length > 0) setActiveIndex((previous) => (previous + 1) % flat.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length > 0) {
        setActiveIndex((previous) => (previous - 1 + flat.length) % flat.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const target = flat[activeIndex];
      if (target) void jumpTo(target.route);
    }
  };

  const renderTitle = (result: SearchResult) => {
    const snippet = snippetOf(result.title, deferred);
    if (!snippet) return result.title;
    return <SnippetText snippet={snippet} />;
  };

  if (!open) return null;

  const hasQuery = deferred.trim() !== '';

  return createPortal(
    <div className="qws-search" role="dialog" aria-modal="true" aria-label="全局搜索">
      <div className="qws-search__backdrop" onClick={() => onOpenChange(false)} />
      <div className="qws-search__panel">
        <div className="qws-search__head">
          <Search size={16} aria-hidden="true" className="qws-search__icon" />
          <input
            ref={inputRef}
            className="qws-search__input"
            value={query}
            placeholder="搜索收藏品、类别、容器、画布文字、图片、词条…"
            aria-label="搜索关键词"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
          />
          <kbd className="qws-search__kbd">Esc</kbd>
        </div>

        <div className="qws-search__scope" role="group" aria-label="搜索范围">
          <button
            type="button"
            className={`qws-search__scope-btn${scope !== 'all' ? ' is-active' : ''}`}
            aria-pressed={scope !== 'all'}
            onClick={() => setScope(tabScope)}
          >
            当前页签（{tabScope === 'character' ? '角色' : '奇物'}）
          </button>
          <button
            type="button"
            className={`qws-search__scope-btn${scope === 'all' ? ' is-active' : ''}`}
            aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}
          >
            全部搜
          </button>
          <span className="qws-search__scope-hint">词条始终全局搜索</span>
        </div>

        <div className="qws-search__body" ref={listRef}>
          {status === 'loading' && (
            <div className="qws-search__state">
              <Loader2 size={14} className="qws-search__spin" aria-hidden="true" />
              正在加载全部收藏品与词条…
            </div>
          )}

          {status === 'error' && (
            <div className="qws-search__state qws-search__state--error">
              <span>搜索数据加载失败：{error ?? '未知错误'}</span>
              <Button size="sm" variant="secondary" onClick={() => void ensureIndex(true)}>
                重试
              </Button>
            </div>
          )}

          {status === 'ready' && index && index.warnings.length > 0 && (
            <div className="qws-search__warn">
              {index.warnings.map((warning) => (
                <div key={warning}>{warning}</div>
              ))}
            </div>
          )}

          {status === 'ready' && !hasQuery && (
            <>
              <div className="qws-search__hintline">
                输入关键词搜索收藏品、类别、容器、画布文字、图片与词条；也可以从最近编辑的收藏品进入。
              </div>
              {recent.length > 0 && (
                <section className="qws-search__group">
                  <div className="qws-search__group-title">
                    最近编辑
                    <span className="qws-search__group-count">{recent.length}</span>
                  </div>
                  {recent.map((entry) => {
                    const kindName = kindNameOf(index?.kinds ?? [], entry.meta.kindId);
                    return (
                      <button
                        key={entry.meta.id}
                        type="button"
                        className="qws-search__row"
                        onClick={() =>
                          void jumpTo(buildSearchRoute(entry.meta.id, { kind: 'character' }))
                        }
                      >
                        <span className="qws-search__row-head">
                          <span className="qws-search__row-title">{entry.meta.name}</span>
                        </span>
                        <span className="qws-search__row-meta">
                          <span className="qws-search__path">收藏品 · {kindName}</span>
                          <span className="qws-search__match">
                            {entry.meta.source.trim() || '原创'}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </section>
              )}
            </>
          )}

          {status === 'ready' && hasQuery && groups.length === 0 && (
            <div className="qws-search__state">
              <span>没有找到「{deferred.trim()}」相关内容</span>
              <span className="qws-search__hintline">
                试试收藏品别名、容器备注、词条要点，或切到「全部搜」。
              </span>
            </div>
          )}

          {status === 'ready' &&
            hasQuery &&
            groups.map((group) => (
              <section className="qws-search__group" key={group.kind}>
                <div className="qws-search__group-title">
                  {group.label}
                  <span className="qws-search__group-count">{group.total}</span>
                </div>
                {group.results.map((result) => {
                  const itemIndex = indexById.get(result.id) ?? -1;
                  return (
                    <button
                      key={result.id}
                      type="button"
                      className={`qws-search__row${itemIndex === activeIndex ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(itemIndex)}
                      onClick={() => void jumpTo(result.route)}
                    >
                      <span className="qws-search__row-head">
                        <span className="qws-search__row-title">{renderTitle(result)}</span>
                        {result.badge && <span className="qws-search__badge">{result.badge}</span>}
                      </span>
                      <span className="qws-search__row-meta">
                        <span className="qws-search__path">{result.pathText}</span>
                        <span className="qws-search__match">匹配 {result.matchedField}</span>
                      </span>
                      {result.detail && (
                        <span className="qws-search__row-detail">
                          <SnippetText snippet={result.detail} />
                        </span>
                      )}
                    </button>
                  );
                })}
                {group.total > group.results.length && (
                  <div className="qws-search__more">
                    还有 {group.total - group.results.length} 条，输入更精确的关键词缩小范围
                  </div>
                )}
              </section>
            ))}
        </div>

        <div className="qws-search__foot">
          <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
          <span>本地内存检索，结果最多缓存 10 秒</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

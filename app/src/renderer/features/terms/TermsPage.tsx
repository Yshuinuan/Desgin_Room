/**
 * 词条库页面（R1–R9、R12）：左侧列表 + 右侧详情 / 编辑。
 * - 搜索 200ms 防抖，类型 / 空词条筛选与三种排序可叠加；
 * - `/terms?term=<id>` 深链接选中词条，不存在时提示并回列表；
 * - 引用扫描只在进入页面、窗口聚焦、词条增删后做（R13）；
 * - 切换词条 / 新建前先 flush 编辑器的未保存内容。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Plus, Search, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import type { TermWithStats } from '../../../shared/types';
import {
  termActions,
  toast,
  useTerms,
  useTermStatus,
  useTermStore,
} from '../../stores';
import { Button, Checkbox, EmptyState, IconButton, Input, Select, Tag } from '../../ui';
import { TermEditor, type TermEditorFlushResult, type TermEditorHandle } from './TermEditor';
import { TermGallery } from './TermGallery';
import { useDebouncedValue, useWindowFocus } from './useTermHooks';
import { useTermKindCatalog } from './useTermKindCatalog';
import { useTermReferenceScan } from './useTermReferenceScan';
import {
  TERMS_VIEW_STORAGE_KEY,
  parseTermsView,
  type TermsView,
} from './galleryModel';
import {
  TERM_SORT_OPTIONS,
  buildTermKindCatalog,
  countEmptyTerms,
  filterAndSortTerms,
  isEmptyTerm,
  termKindFilterFromValue,
  termKindFilterToValue,
  termKindLabel,
  resolveTermKind,
  type TermFilterState,
  type TermKindFilter,
  type TermSortMode,
} from './termLogic';
import './terms.css';

const SEARCH_DEBOUNCE_MS = 200;

function referenceCountOf(term: TermWithStats, counts: Map<string, number> | null): number {
  return counts?.get(term.id) ?? term.referenceCount;
}

export function TermsPage() {
  const terms = useTerms();
  const status = useTermStatus();
  const scan = useTermReferenceScan();
  const kindData = useTermKindCatalog();
  const [searchParams, setSearchParams] = useSearchParams();
  const editorRef = useRef<TermEditorHandle>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<TermsView>(() => {
    try {
      return parseTermsView(window.localStorage.getItem(TERMS_VIEW_STORAGE_KEY));
    } catch {
      return 'list';
    }
  });
  const [galleryRefreshToken, setGalleryRefreshToken] = useState(0);
  const [queryInput, setQueryInput] = useState('');
  const debouncedQuery = useDebouncedValue(queryInput, SEARCH_DEBOUNCE_MS);
  const [kindFilter, setKindFilter] = useState<TermKindFilter>({ scope: 'all' });
  const [emptyOnly, setEmptyOnly] = useState(false);
  const [sort, setSort] = useState<TermSortMode>('recent');

  // 词条里出现的已删除 / 未知 kind 也要进「未知」组，筛选下拉才能选到。
  const catalog = useMemo(
    () => buildTermKindCatalog(kindData.kinds, terms.map((term) => term.kind)),
    [kindData.kinds, terms],
  );

  const selectedTerm = selectedId ? terms.find((term) => term.id === selectedId) ?? null : null;
  const urlTermId = searchParams.get('term');
  /**
   * 上一次已经处理过的 URL term。
   * state 与 URL 不是同一次提交：点「新建词条」时会先 setCreating/setSelectedId，再 router 把 URL 清掉；
   * 中间那次 render 的 urlTermId 还是旧值，若不记录，就会把刚打开的新建稿重新选中回旧词条。
   */
  const handledUrlTermRef = useRef<string | null>(null);

  useEffect(() => {
    if (status === 'idle') void termActions.load();
  }, [status]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TERMS_VIEW_STORAGE_KEY, view);
    } catch {
      /* localStorage 不可用时只保留当前会话 */
    }
  }, [view]);

  // 窗口重新聚焦：刷新词条与引用数（R13；不在每次渲染做）。
  useWindowFocus(() => {
    if (useTermStore.getState().status !== 'loading') void termActions.load();
  });

  const filters = useMemo<TermFilterState>(
    () => ({ query: debouncedQuery, kind: kindFilter, emptyOnly, sort }),
    [debouncedQuery, kindFilter, emptyOnly, sort],
  );
  const visibleTerms = useMemo(
    () => filterAndSortTerms(terms, filters, catalog),
    [terms, filters, catalog],
  );
  const emptyCount = useMemo(() => countEmptyTerms(terms), [terms]);
  const hasNarrowingFilter =
    Boolean(queryInput.trim()) || kindFilter.scope !== 'all' || emptyOnly;

  // 品类配置刷新后，若当前筛选组 / 类型已不存在，回到「全部类型」而不是显示空下拉。
  useEffect(() => {
    if (
      kindFilter.scope === 'group' &&
      !catalog.groups.some((group) => group.id === kindFilter.groupId)
    ) {
      setKindFilter({ scope: 'all' });
    } else if (kindFilter.scope === 'kind' && !catalog.byId.has(kindFilter.kindId)) {
      setKindFilter({ scope: 'all' });
    }
  }, [catalog, kindFilter]);

  const selectTermById = useCallback(
    async (termId: string | null, options: { syncUrl?: boolean } = {}): Promise<boolean> => {
      const syncUrl = options.syncUrl ?? true;
      if (!creating && selectedId === termId) return true;

      const result: TermEditorFlushResult | undefined = await editorRef.current?.flush();
      if (result && !result.ok) {
        toast(result.error, 'error', 5000);
        return false;
      }
      setSelectedId(termId);
      setCreating(false);
      if (syncUrl) {
        setSearchParams(termId ? { term: termId } : {}, { replace: true });
      }
      return true;
    },
    [creating, selectedId, setSearchParams],
  );

  const openCreate = useCallback(async (): Promise<void> => {
    const result: TermEditorFlushResult | undefined = await editorRef.current?.flush();
    if (result && !result.ok) {
      toast(result.error, 'error', 5000);
      return;
    }
    setSelectedId(null);
    setCreating(true);
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  // 深链接：`/terms?term=<id>` 选中词条；不存在时提示并回列表（R4、AC10）。
  useEffect(() => {
    if (!urlTermId) {
      handledUrlTermRef.current = null;
      return;
    }
    if (urlTermId === handledUrlTermRef.current) return;
    if (urlTermId === selectedId) {
      handledUrlTermRef.current = urlTermId;
      return;
    }
    // 词条列表还没就绪时不要提前标记「已处理」，否则加载完成后会错过深链接。
    if (status !== 'ready') return;

    handledUrlTermRef.current = urlTermId;
    const found = terms.find((term) => term.id === urlTermId);
    if (!found) {
      // store 可能还没包含刚在别处创建的词条：先刷新一次再判定，避免误报「不存在」。
      void (async () => {
        const refreshed = await termActions.load();
        if (!refreshed.ok) {
          handledUrlTermRef.current = null;
          toast(`词条列表刷新失败：${refreshed.error.message}`, 'error', 5000);
          return;
        }
        if (refreshed.data.some((term) => term.id === urlTermId)) {
          void selectTermById(urlTermId, { syncUrl: false });
          return;
        }
        toast('词条不存在或已删除', 'warning', 4000);
        void selectTermById(null, { syncUrl: false });
        setSearchParams({}, { replace: true });
      })();
      return;
    }
    void selectTermById(urlTermId, { syncUrl: false });
    // selectTermById 内部会 flush 当前编辑；失败时停留在原处，URL 由用户下一次选择修正。
  }, [urlTermId, selectedId, creating, status, terms, selectTermById, setSearchParams]);

  // 选中的词条在别处被删 / 刷新后消失。
  useEffect(() => {
    if (!selectedId || status !== 'ready') return;
    if (terms.some((term) => term.id === selectedId)) return;
    setSelectedId(null);
    setSearchParams({}, { replace: true });
    toast('选中的词条已不存在', 'warning', 4000);
  }, [terms, status, selectedId, setSearchParams]);

  const handleCreated = (termId: string): void => {
    setCreating(false);
    setSelectedId(termId);
    setSearchParams({ term: termId }, { replace: true });
    setGalleryRefreshToken((value) => value + 1);
    void scan.refresh();
  };

  const handleDeleted = (termId: string): void => {
    if (selectedId === termId) setSelectedId(null);
    setCreating(false);
    setSearchParams({}, { replace: true });
    setGalleryRefreshToken((value) => value + 1);
    void scan.refresh();
  };

  const handleRenamed = (): void => {
    setGalleryRefreshToken((value) => value + 1);
  };

  const clearFilters = (): void => {
    setQueryInput('');
    setKindFilter({ scope: 'all' });
    setEmptyOnly(false);
    setSort('recent');
  };

  const listStatus = ((): 'ready' | 'loading' | 'error' => {
    if (status === 'loading' && terms.length === 0) return 'loading';
    if (status === 'error' && terms.length === 0) return 'error';
    return 'ready';
  })();

  return (
    <div className="qws-terms">
      <header className="qws-terms__header">
        <div>
          <h1 className="qws-terms__title">词条库</h1>
          <p className="qws-terms__description">
            跨收藏品复用的概念资产。名称全局唯一；画布上的词条卡只存 id，改名后自动跟随。
          </p>
        </div>
        <div className="qws-terms__header-side">
          <div className="qws-terms__view-switch" role="tablist" aria-label="词条库视图">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'list'}
              className={view === 'list' ? 'is-active' : undefined}
              onClick={() => setView('list')}
            >
              列表
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'gallery'}
              className={view === 'gallery' ? 'is-active' : undefined}
              onClick={() => setView('gallery')}
            >
              图片
            </button>
          </div>
          <div className="qws-terms__stats" aria-live="polite">
            共 {terms.length} 个词条 · 空词条 {emptyCount}
          </div>
        </div>
      </header>

      {view === 'list' && (
        <div className="qws-terms__toolbar">
          <div className="qws-terms__search">
            <Search size={14} aria-hidden="true" className="qws-terms__search-icon" />
            <Input
              value={queryInput}
              placeholder="搜索名称、别名、一句话、要点"
              aria-label="搜索词条"
              onChange={(event) => setQueryInput(event.target.value)}
            />
            {queryInput && (
              <IconButton
                className="qws-terms__search-clear"
                size="sm"
                label="清空搜索"
                onClick={() => setQueryInput('')}
              >
                <X size={13} />
              </IconButton>
            )}
          </div>

          <div className="qws-terms__filters" role="group" aria-label="按类型筛选">
            <label className="qws-terms__kind-filter">
              <span>类型</span>
              <Select
                value={termKindFilterToValue(kindFilter)}
                aria-label="按类型筛选"
                onChange={(event) =>
                  setKindFilter(termKindFilterFromValue(event.target.value))
                }
              >
                <option value="all">全部类型</option>
                {catalog.groups.map((group) => (
                  <optgroup key={group.id} label={group.name}>
                    <option
                      value={termKindFilterToValue({ scope: 'group', groupId: group.id })}
                    >
                      {group.name}（全部）
                    </option>
                    {group.options.map((option) => (
                      <option
                        key={option.id}
                        value={termKindFilterToValue({ scope: 'kind', kindId: option.id })}
                      >
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </label>
            <div className="qws-terms__filter-spacer" />
            <Checkbox
              checked={emptyOnly}
              onChange={setEmptyOnly}
              label={`只看空词条（${emptyCount}）`}
            />
            <label className="qws-terms__sort">
              <span>排序</span>
              <Select
                value={sort}
                aria-label="排序方式"
                onChange={(event) => setSort(event.target.value as TermSortMode)}
              >
                {TERM_SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </label>
          </div>
        </div>
      )}

      {kindData.status === 'error' && (
        <div className="qws-terms__warning" role="status">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>
            品类配置读取失败：{kindData.error ?? '未知错误'}；词条类型暂显示
            {kindData.fallback ? '内置兜底' : '上次数据'}。
          </span>
          <Button size="sm" variant="ghost" onClick={() => void kindData.refresh()}>
            重试
          </Button>
        </div>
      )}

      {view === 'list' && emptyOnly && (
        <div className="qws-terms__empty-note">
          只看空词条（{emptyCount} 个）：没有一句话、也没有要点。别名、类型、参考图不算内容。
        </div>
      )}

      {view === 'list' && scan.status === 'error' && (
        <div className="qws-terms__warning" role="status">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{scan.error}；卡片仍显示主进程统计的引用数，可能偏低。</span>
          <Button size="sm" variant="ghost" onClick={() => void scan.refresh()}>
            重新统计
          </Button>
        </div>
      )}

      {status === 'error' && terms.length > 0 && (
        <div className="qws-terms__warning" role="status">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>词条刷新失败，当前显示的是上次加载的数据。</span>
          <Button size="sm" variant="ghost" onClick={() => void termActions.load()}>
            重试
          </Button>
        </div>
      )}

      <div
        className={`qws-terms__body${view === 'gallery' ? ' qws-terms__body--gallery' : ''}`}
      >
        {view === 'list' && (
          <section className="qws-terms__list-pane" aria-label="词条列表">
          <div className="qws-terms__list-head">
            <Button variant="primary" size="sm" onClick={() => void openCreate()}>
              <Plus size={14} aria-hidden="true" />
              新建词条
            </Button>
            <span className="qws-terms__list-count">
              {visibleTerms.length === terms.length
                ? `${terms.length} 个`
                : `${visibleTerms.length} / ${terms.length} 个`}
            </span>
          </div>

          <div className="qws-terms__list-scroll">
            {listStatus === 'loading' ? (
              <div className="qws-terms__state">正在加载词条…</div>
            ) : listStatus === 'error' ? (
              <div className="qws-terms__state qws-terms__state--error">
                <p>{useTermStore.getState().error ?? '词条读取失败'}</p>
                <Button size="sm" onClick={() => void termActions.load()}>
                  重试
                </Button>
              </div>
            ) : terms.length === 0 ? (
              <EmptyState
                title="还没有词条"
                description="建一个，词条可以跨收藏品复用。"
                action={
                  <Button variant="primary" size="sm" onClick={() => void openCreate()}>
                    新建词条
                  </Button>
                }
              />
            ) : visibleTerms.length === 0 ? (
              <EmptyState
                title="没有匹配的词条"
                description="换个关键词，或清空筛选条件。"
                action={
                  <Button size="sm" onClick={clearFilters}>
                    清空筛选
                  </Button>
                }
              />
            ) : (
              <ul className="qws-terms__cards">
                {visibleTerms.map((term) => {
                  const empty = isEmptyTerm(term);
                  const count = referenceCountOf(term, scan.counts);
                  const selected = !creating && term.id === selectedId;
                  return (
                    <li key={term.id}>
                      <button
                        type="button"
                        className={`qws-term-card${selected ? ' is-selected' : ''}${
                          empty ? ' is-empty' : ''
                        }`}
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => void selectTermById(term.id)}
                      >
                        <span className="qws-term-card__top">
                          <span className="qws-term-card__name">{term.name}</span>
                          <span
                            className="qws-term-card__kind"
                            title={`${resolveTermKind(catalog, term.kind).groupName} · ${termKindLabel(
                              term.kind,
                              catalog,
                            )}`}
                          >
                            {termKindLabel(term.kind, catalog)}
                          </span>
                        </span>
                        <span className="qws-term-card__summary">
                          {term.summary.trim() || '还没有一句话'}
                        </span>
                        <span className="qws-term-card__footer">
                          <span className="qws-term-card__references">引用 {count}</span>
                          {empty && <Tag tone="warning">空</Tag>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {hasNarrowingFilter && visibleTerms.length > 0 && (
              <div className="qws-terms__list-foot">
                <Button size="sm" variant="ghost" onClick={clearFilters}>
                  清空筛选
                </Button>
              </div>
            )}
          </div>
        </section>
        )}

        <TermGallery
          active={view === 'gallery'}
          refreshToken={galleryRefreshToken}
          onSelectTerm={(termId) => void selectTermById(termId)}
        />

        <section className="qws-terms__detail" aria-label="词条详情">
          {creating ? (
            <TermEditor
              key="new"
              ref={editorRef}
              term={null}
              onCreated={handleCreated}
              onDeleted={handleDeleted}
              onRenamed={handleRenamed}
            />
          ) : selectedTerm ? (
            <TermEditor
              key={selectedTerm.id}
              ref={editorRef}
              term={selectedTerm}
              onCreated={handleCreated}
              onDeleted={handleDeleted}
              onRenamed={handleRenamed}
            />
          ) : (
            <div className="qws-terms__guide">
              <EmptyState
                title="选择一个词条"
                description="从词条列表或图片归属选择词条查看详情；也可以新建一个，稍后补内容。"
                action={
                  <Button variant="primary" size="sm" onClick={() => void openCreate()}>
                    <Plus size={14} aria-hidden="true" />
                    新建词条
                  </Button>
                }
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

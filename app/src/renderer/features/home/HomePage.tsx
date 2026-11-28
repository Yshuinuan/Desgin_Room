import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, FolderOpen, Plus, RefreshCw } from 'lucide-react';

import type {
  CanvasDoc,
  CharacterMeta,
  CharacterSummary,
  KindConfig,
} from '../../../shared/types';
import {
  characterActions,
  confirm,
  getQws,
  openContextMenu,
  toast,
  unwrap,
  useCharacterStore,
} from '../../stores';
import { Button, EmptyState, Select } from '../../ui';
import { invalidateSearchCache } from '../search/searchCache';
import { CharacterFormDialog } from './CharacterFormDialog';
import { CreateCollectibleDialog } from './CreateCollectibleDialog';
import { RoleCard } from './RoleCard';
import {
  collectTags,
  countDeletionImpact,
  defaultCreateKindId,
  deletionMessage,
  filterAndSortCharacters,
  formatTabCount,
  formFromMeta,
  formToCreateInput,
  formToMetaPatch,
  hasActiveFilter,
  HOME_FILTER_OPTIONS,
  HOME_SORT_OPTIONS,
  HOME_TABS,
  readHomeTab,
  readLastOtherKindId,
  splitByHomeTab,
  summarizeWall,
  tabOfKindId,
  writeHomeTab,
  writeLastOtherKindId,
  type CharacterFailure,
  type CharacterFormValues,
  type HomeFilter,
  type HomeQuery,
  type HomeSort,
  type HomeTab,
} from './homeModel';
import './home.css';

type PageStatus = 'loading' | 'ready' | 'error';

interface EditTarget {
  characterId: string;
  meta: CharacterMeta;
  doc: CanvasDoc;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const EMPTY_QUERY: HomeQuery = { sort: 'recent', filter: 'all', tag: null };

/**
 * 首页「奇物收藏室」（06 §6.1–§6.3）：
 * - 角色 / 奇物双页签，默认页签记住上次；每个页签独立排序/筛选/标签；
 * - 页面级唯一「新建」在页签之外，打开「建立收藏品」弹窗（顶部品类页签）；
 * - 卡片口径：角色「服装 N 套 · 动作 M 个」，奇物「品类 + 类别 N 个」；都显示进度与未归档。
 */
export function HomePage() {
  const navigate = useNavigate();
  const currentCharacterId = useCharacterStore((state) => state.characterId);
  const storage = typeof localStorage === 'undefined' ? null : localStorage;

  const [tab, setTab] = useState<HomeTab>(() => readHomeTab(storage));
  const [collections, setCollections] = useState<CharacterSummary[]>([]);
  const [kinds, setKinds] = useState<KindConfig[]>([]);
  const [kindsError, setKindsError] = useState<string | null>(null);
  const [failures, setFailures] = useState<CharacterFailure[]>([]);
  const [status, setStatus] = useState<PageStatus>('loading');
  const [error, setError] = useState<string | null>(null);

  const [queries, setQueries] = useState<Record<HomeTab, HomeQuery>>({
    character: { ...EMPTY_QUERY },
    other: { ...EMPTY_QUERY },
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [createInitialKindId, setCreateInitialKindId] = useState('character');
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async (options: { silent?: boolean } = {}): Promise<void> => {
    if (!options.silent) setStatus('loading');
    const api = getQws();
    try {
      const [listResult, failureResult, kindsResult] = await Promise.all([
        api.characters.list(),
        api.characters.listFailures(),
        api.kinds ? api.kinds.list() : Promise.resolve(null),
      ]);
      if (!listResult.ok) throw new Error(listResult.error.message);
      setCollections(listResult.data);

      if (failureResult.ok) {
        setFailures(failureResult.data);
      } else {
        setFailures([]);
        toast(`读取失败目录列表失败：${failureResult.error.message}`, 'warning', 5000);
      }

      if (kindsResult === null) {
        setKindsError('当前预加载未提供品类配置接口，请更新到 v3');
      } else if (kindsResult.ok) {
        setKinds(kindsResult.data);
        setKindsError(null);
      } else {
        // 保留已有品类列表，只提示刷新失败；建立弹窗会显示错误。
        setKindsError(kindsResult.error.message);
      }

      setError(null);
      setStatus('ready');
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      setStatus((previous) => (previous === 'ready' ? 'ready' : 'error'));
      if (options.silent) toast(`刷新收藏品列表失败：${message}`, 'error', 5000);
    }
  }, []);

  useEffect(() => {
    // 从画布返回时 WorkspacePage 的 unload 落盘是异步的；先落盘再读列表，避免旧计数。
    void characterActions.forceSave().then(() => refresh());
  }, [refresh]);

  // R8：首页驻留期间重新聚焦窗口静默刷新一次（不闪）。
  useEffect(() => {
    const handleFocus = (): void => {
      void refresh({ silent: true });
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refresh]);

  const tabItems = useMemo(() => splitByHomeTab(collections), [collections]);
  const items = tabItems[tab];
  const activeQuery = queries[tab];
  const tags = useMemo(() => collectTags(items), [items]);
  const stats = useMemo(() => summarizeWall(items), [items]);
  const visible = useMemo(
    () => filterAndSortCharacters(items, activeQuery),
    [items, activeQuery],
  );
  const filtersActive = hasActiveFilter({ filter: activeQuery.filter, tag: activeQuery.tag });
  const editInitial = useMemo(
    () => (editTarget ? formFromMeta(editTarget.meta) : undefined),
    [editTarget],
  );

  const patchQuery = (patch: Partial<HomeQuery>): void => {
    setQueries((previous) => ({ ...previous, [tab]: { ...previous[tab], ...patch } }));
  };

  const changeTab = (next: HomeTab): void => {
    setTab(next);
    writeHomeTab(next, storage);
  };

  // 当前页签的标签被删掉后回落到第一个；标签全没了退回「全部」，避免筛选卡在空结果。
  useEffect(() => {
    if (activeQuery.tag !== null && !tags.includes(activeQuery.tag)) {
      patchQuery({ tag: tags[0] ?? null });
    }
    if (activeQuery.filter === 'tag' && tags.length === 0) {
      patchQuery({ filter: 'all', tag: null });
    }
    // patchQuery 依赖 tab，语义等同于当前页签变化。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tags, activeQuery.tag, activeQuery.filter, tab]);

  const clearFilters = (): void => {
    patchQuery({ filter: 'all', tag: null });
  };

  const chooseFilter = (next: HomeFilter): void => {
    if (next === 'tag') {
      patchQuery({ filter: next, tag: activeQuery.tag ?? tags[0] ?? null });
    } else {
      patchQuery({ filter: next, tag: null });
    }
  };

  const openDataRoot = async (): Promise<void> => {
    try {
      unwrap(await getQws().app.openDataRoot());
    } catch (caught) {
      toast(`无法打开数据目录：${errorMessage(caught)}`, 'error', 5000);
    }
  };

  /** R5：只读地把坏目录显示在文件管理器中，不做修复或写回。 */
  const revealFailure = async (failure: CharacterFailure): Promise<void> => {
    try {
      unwrap(await getQws().characters.revealFolder(failure.folder));
    } catch (caught) {
      toast(`无法打开收藏品目录：${errorMessage(caught)}`, 'error', 5000);
    }
  };

  const openWorkspace = useCallback(
    async (characterId: string): Promise<void> => {
      const saved = await characterActions.forceSave();
      if (!saved) {
        toast('当前收藏品保存失败，已取消打开；请先在状态条重试保存。', 'error', 6000);
        return;
      }
      navigate(`/character/${characterId}/workspace`);
    },
    [navigate],
  );

  const openCreateDialog = (): void => {
    setFormError(null);
    setCreateInitialKindId(defaultCreateKindId(tab, kinds, readLastOtherKindId(storage)));
    setCreateOpen(true);
  };

  const submitCreate = async (values: CharacterFormValues, kindId: string): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      const saved = await characterActions.forceSave();
      if (!saved) {
        setFormError('当前收藏品保存失败，已取消新建；请先在状态条重试保存。');
        return;
      }
      const bundle = unwrap(
        await getQws().characters.create({ ...formToCreateInput(values), kindId }),
      );
      if (tabOfKindId(kindId) === 'other') writeLastOtherKindId(kindId, storage);
      invalidateSearchCache();
      setCreateOpen(false);
      toast('收藏品已创建', 'success');
      navigate(`/character/${bundle.meta.id}/workspace`);
    } catch (caught) {
      setFormError(`创建失败：${errorMessage(caught)}`);
    } finally {
      setSubmitting(false);
    }
  };

  /** 建立弹窗里的「＋ 新建品类」：就地创建并追加到页签，随后自动选中。 */
  const createKind = async (name: string): Promise<KindConfig> => {
    const api = getQws().kinds;
    if (!api) throw new Error('当前预加载未提供品类配置接口，请更新到 v3');
    const kind = unwrap(await api.create({ name: name.trim() }));
    setKinds((previous) =>
      previous.some((item) => item.id === kind.id) ? previous : [...previous, kind],
    );
    setKindsError(null);
    invalidateSearchCache();
    toast(`品类「${kind.name}」已创建`, 'success');
    return kind;
  };

  const beginEdit = async (character: CharacterSummary): Promise<void> => {
    try {
      const state = useCharacterStore.getState();
      if (state.characterId === character.id) {
        const saved = await characterActions.forceSave();
        if (!saved) {
          toast('当前收藏品保存失败，已取消编辑；请先在状态条重试保存。', 'error', 6000);
          return;
        }
      }
      const bundle = unwrap(await getQws().characters.load(character.id));
      setFormError(null);
      setEditTarget({ characterId: character.id, meta: bundle.meta, doc: bundle.doc });
    } catch (caught) {
      toast(`读取收藏品失败：${errorMessage(caught)}`, 'error', 6000);
    }
  };

  const submitEdit = async (values: CharacterFormValues): Promise<void> => {
    if (!editTarget) return;
    const patch = formToMetaPatch(values);
    if (!patch.name) {
      setFormError('名字不能为空');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const state = useCharacterStore.getState();
      if (
        state.characterId === editTarget.characterId &&
        state.status === 'ready' &&
        state.meta !== null
      ) {
        // 当前打开的收藏品走 store，保证自动保存 / 内存状态一致。
        if (!characterActions.setMeta(patch)) throw new Error('名字不能为空');
        const saved = await characterActions.forceSave();
        if (!saved) {
          throw new Error(useCharacterStore.getState().saveError ?? '保存失败');
        }
      } else {
        // 未打开的收藏品：读最新文档后只合并元信息，避免覆盖画布（品类锁死不在这里改）。
        const bundle = unwrap(await getQws().characters.load(editTarget.characterId));
        const meta: CharacterMeta = {
          ...bundle.meta,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        unwrap(await getQws().characters.save(editTarget.characterId, { meta, doc: bundle.doc }));
      }
      setEditTarget(null);
      invalidateSearchCache();
      toast('收藏品信息已保存', 'success');
      await refresh({ silent: true });
    } catch (caught) {
      setFormError(`保存失败：${errorMessage(caught)}`);
    } finally {
      setSubmitting(false);
    }
  };

  const beginDelete = async (character: CharacterSummary): Promise<void> => {
    let impact;
    try {
      const bundle = unwrap(await getQws().characters.load(character.id));
      impact = countDeletionImpact(bundle.doc);
    } catch (caught) {
      toast(`读取收藏品失败，无法删除：${errorMessage(caught)}`, 'error', 6000);
      return;
    }

    const accepted = await confirm({
      title: `删除收藏品「${character.name}」`,
      message: deletionMessage(character.name, impact),
      confirmLabel: '删除收藏品',
      danger: true,
    });
    if (!accepted) return;

    const isCurrent = useCharacterStore.getState().characterId === character.id;
    if (isCurrent) {
      const saved = await characterActions.forceSave();
      if (!saved) {
        toast('当前收藏品保存失败，已取消删除；请先在状态条重试保存。', 'error', 6000);
        return;
      }
      await characterActions.close();
    }

    try {
      unwrap(await getQws().characters.remove(character.id));
      invalidateSearchCache();
      toast(`已删除收藏品「${character.name}」`, 'success');
      await refresh({ silent: true });
    } catch (caught) {
      toast(`删除失败：${errorMessage(caught)}`, 'error', 6000);
      await refresh({ silent: true });
    }
  };

  const openMenu = (event: ReactMouseEvent<HTMLElement>, character: CharacterSummary): void => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || rect.right;
    const y = event.clientY || rect.bottom;
    openContextMenu(x, y, [
      { id: 'open', label: '打开工作台', onSelect: () => void openWorkspace(character.id) },
      { id: 'edit', label: '编辑信息', onSelect: () => void beginEdit(character) },
      { id: 'separator', separator: true },
      {
        id: 'delete',
        label: '删除收藏品',
        danger: true,
        onSelect: () => void beginDelete(character),
      },
    ]);
  };

  const tabLabel = tab === 'character' ? '角色' : '奇物';
  const errorPanel = (
    <div className="qws-error-panel" role="alert">
      <div className="qws-error-panel__title">收藏品列表读取失败</div>
      <div className="qws-error-panel__message">{error ?? '未知错误'}</div>
      <div className="qws-error-panel__message">
        数据目录可能被移动、占用或没有读取权限。可以重试，或打开数据目录检查文件。
      </div>
      <div className="qws-error-panel__actions">
        <Button variant="primary" onClick={() => void refresh()}>
          <RefreshCw size={14} aria-hidden="true" />
          重试
        </Button>
        <Button variant="secondary" onClick={() => void openDataRoot()}>
          <FolderOpen size={14} aria-hidden="true" />
          打开数据目录
        </Button>
      </div>
    </div>
  );

  return (
    <div className="qws-home qws-rolewall">
      <header className="qws-rolewall__header">
        <div className="qws-rolewall__heading">
          <h1 className="qws-rolewall__title">奇物收藏室</h1>
          <p className="qws-rolewall__hint">
            {status === 'ready'
              ? `${formatTabCount(tab, stats.total)} · ${stats.unfinished} 个没拆完 · ${stats.unarchived} 个有未归档${
                  failures.length > 0 ? ` · ${failures.length} 个目录读取失败` : ''
                }`
              : '本地单人使用的收藏品拆解工作台'}
          </p>
        </div>
        <Button variant="primary" onClick={openCreateDialog}>
          <Plus size={14} aria-hidden="true" />
          新建
        </Button>
      </header>

      <div className="qws-rolewall__tabs" role="tablist" aria-label="收藏品页签">
        {HOME_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`qws-rolewall__tab${tab === item.id ? ' is-active' : ''}`}
            onClick={() => changeTab(item.id)}
          >
            {item.label}
            <span className="qws-rolewall__tab-count">{tabItems[item.id].length}</span>
          </button>
        ))}
      </div>

      {status === 'error' ? (
        errorPanel
      ) : (
        <>
          <div className="qws-rolewall__filters" role="group" aria-label="筛选与排序">
            <div className="qws-rolewall__chips" role="group" aria-label="筛选">
              {HOME_FILTER_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`qws-chip${activeQuery.filter === option.value ? ' is-active' : ''}`}
                  aria-pressed={activeQuery.filter === option.value}
                  disabled={option.value === 'tag' && tags.length === 0 && activeQuery.filter !== 'tag'}
                  title={
                    option.value === 'tag' && tags.length === 0
                      ? `还没有任何${tabLabel}标签`
                      : undefined
                  }
                  onClick={() => chooseFilter(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <label className="qws-rolewall__field">
              标签
              <Select
                aria-label="按标签筛选"
                value={activeQuery.filter === 'tag' ? (activeQuery.tag ?? '') : ''}
                disabled={tags.length === 0}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value) {
                    patchQuery({ tag: value, filter: 'tag' });
                  } else {
                    patchQuery({ tag: null, filter: activeQuery.filter === 'tag' ? 'all' : activeQuery.filter });
                  }
                }}
              >
                <option value="">全部标签</option>
                {tags.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </label>

            <label className="qws-rolewall__field">
              排序
              <Select
                aria-label="排序方式"
                value={activeQuery.sort}
                onChange={(event) =>
                  patchQuery({ sort: event.target.value as HomeSort })
                }
              >
                {HOME_SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </label>

            <span className="qws-rolewall__spacer" />

            {filtersActive && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                清除筛选
              </Button>
            )}
          </div>

          {failures.length > 0 && (
            <section className="qws-rolewall__failures" aria-label="读取失败的收藏品目录">
              <div className="qws-rolewall__failures-head">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>
                  有 {failures.length} 个收藏品目录读取失败，未显示在首页。应用没有修改这些文件；
                  修好文件后点「重试」，或打开所在目录手工检查。
                </span>
                <Button variant="ghost" size="sm" onClick={() => void refresh({ silent: true })}>
                  重试
                </Button>
              </div>
              <div className="qws-rolewall__failure-grid">
                {failures.map((failure) => (
                  <article className="qws-failure-card" key={failure.path}>
                    <div className="qws-failure-card__top">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span className="qws-failure-card__name" title={failure.folder}>
                        {failure.folder}
                      </span>
                      <span className="qws-failure-card__badge">读取失败</span>
                    </div>
                    <div className="qws-failure-card__path" title={failure.path}>
                      {failure.path}
                    </div>
                    <div className="qws-failure-card__message">{failure.message}</div>
                    <div className="qws-failure-card__actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void revealFailure(failure)}
                      >
                        <FolderOpen size={14} aria-hidden="true" />
                        打开所在目录
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {error !== null && status === 'ready' && (
            <div className="qws-rolewall__banner qws-rolewall__banner--error" role="alert">
              <span>刷新收藏品列表失败：{error}</span>
              <Button variant="ghost" size="sm" onClick={() => void refresh()}>
                重试
              </Button>
            </div>
          )}

          {status === 'loading' && collections.length === 0 && (
            <div className="qws-loading">正在加载收藏品…</div>
          )}

          {status === 'ready' && items.length === 0 && (
            <div className="qws-rolewall__empty">
              <EmptyState
                title={tab === 'character' ? '还没有角色' : '还没有奇物'}
                description="点右上角「新建」开始拆解。数据会保存为本地文件。"
              />
            </div>
          )}

          {items.length > 0 && visible.length === 0 && (
            <div className="qws-rolewall__empty">
              <EmptyState
                title="没有符合条件的收藏品"
                description="换一个筛选条件，或清除筛选看看全部。"
                action={
                  <Button variant="secondary" onClick={clearFilters}>
                    清除筛选
                  </Button>
                }
              />
            </div>
          )}

          {visible.length > 0 && (
            <div className="qws-rolewall__grid">
              {visible.map((character) => {
                const variant = tabOfKindId(character.kindId);
                return (
                  <RoleCard
                    key={character.id}
                    character={character}
                    variant={variant}
                    kindName={character.kindName}
                    isCurrent={character.id === currentCharacterId}
                    onOpen={() => void openWorkspace(character.id)}
                    onMenu={(event) => openMenu(event, character)}
                  />
                );
              })}
            </div>
          )}
        </>
      )}

      <CreateCollectibleDialog
        open={createOpen}
        kinds={kinds}
        kindsError={kindsError}
        initialKindId={createInitialKindId}
        existing={collections}
        submitting={submitting}
        error={formError}
        onOpenChange={(next) => {
          if (!submitting) {
            setCreateOpen(next);
            if (!next) setFormError(null);
          }
        }}
        onRetryKinds={() => void refresh({ silent: true })}
        onCreateKind={createKind}
        onCreate={(values, kindId) => void submitCreate(values, kindId)}
      />

      <CharacterFormDialog
        open={editTarget !== null}
        mode="edit"
        initial={editInitial}
        submitting={submitting}
        error={formError}
        existing={collections}
        excludeId={editTarget?.characterId}
        onOpenChange={(next) => {
          if (!next && !submitting) {
            setEditTarget(null);
            setFormError(null);
          }
        }}
        onSubmit={(values) => void submitEdit(values)}
      />
    </div>
  );
}

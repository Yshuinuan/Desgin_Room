import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, FolderOpen, Plus, RefreshCw } from 'lucide-react';

import type { CanvasDoc, CharacterMeta, CharacterSummary } from '../../../shared/types';
import {
  characterActions,
  confirm,
  getQws,
  openContextMenu,
  toast,
  unwrap,
  useCharacterStore,
} from '../../stores';
import { Button, EmptyState, Input, Select, isImeEnter } from '../../ui';
import { invalidateSearchCache } from '../search/searchCache';
import { CharacterFormDialog } from './CharacterFormDialog';
import { RoleCard } from './RoleCard';
import {
  collectTags,
  countDeletionImpact,
  deletionMessage,
  EMPTY_CHARACTER_FORM,
  filterAndSortCharacters,
  formFromMeta,
  formToCreateInput,
  formToMetaPatch,
  hasActiveFilter,
  HOME_FILTER_OPTIONS,
  HOME_SORT_OPTIONS,
  summarizeWall,
  type CharacterFailure,
  type CharacterFormValues,
  type HomeFilter,
  type HomeSort,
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

/**
 * 首页角色墙（R1–R4、R8、R9）：
 * 卡片 + 排序筛选 + 新建/编辑/删除 + 空状态 / 读取失败重试。
 * 数据全部来自 P0 的 `characters.list()` 摘要（进度 A1、未归档、封面回退都在主进程算好）。
 */
export function HomePage() {
  const navigate = useNavigate();
  const currentCharacterId = useCharacterStore((state) => state.characterId);

  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  /**
   * 读取失败的角色目录（R5）。`characters.list()` 会跳过坏目录以保证首页可用，
   * 失败项由 `listFailures()` 单独返回；这里只读展示，不自动修复、不覆盖原文件。
   */
  const [failures, setFailures] = useState<CharacterFailure[]>([]);
  const [status, setStatus] = useState<PageStatus>('loading');
  const [error, setError] = useState<string | null>(null);

  const [sort, setSort] = useState<HomeSort>('recent');
  const [filter, setFilter] = useState<HomeFilter>('all');
  const [tag, setTag] = useState<string | null>(null);

  const [quickName, setQuickName] = useState('');
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createInitial, setCreateInitial] = useState<CharacterFormValues>(EMPTY_CHARACTER_FORM);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async (options: { silent?: boolean } = {}): Promise<void> => {
    if (!options.silent) setStatus('loading');
    try {
      const listResult = await getQws().characters.list();
      if (!listResult.ok) throw new Error(listResult.error.message);
      setCharacters(listResult.data);
      // list() 内部已记录同一轮扫描的失败项；紧接着取失败列表可复用，避免重复读盘。
      const failureResult = await getQws().characters.listFailures();
      if (failureResult.ok) {
        setFailures(failureResult.data);
      } else {
        setFailures([]);
        toast(`读取失败目录列表失败：${failureResult.error.message}`, 'warning', 5000);
      }
      setError(null);
      setStatus('ready');
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      setStatus((previous) => (previous === 'ready' ? 'ready' : 'error'));
      if (options.silent) toast(`刷新角色列表失败：${message}`, 'error', 5000);
    }
  }, []);

  useEffect(() => {
    // 从工作台返回时 WorkspacePage 的 unload 落盘是异步的；先等当前角色强制落盘再读列表，
    // 避免「刚建完类别就回首页」看到旧计数（R3 / 01 §15-1）。
    void characterActions.forceSave().then(() => refresh());
  }, [refresh]);

  // R8：从工作台返回由挂载刷新覆盖；首页驻留期间重新聚焦窗口再刷一次（静默，不闪）。
  useEffect(() => {
    const handleFocus = (): void => {
      void refresh({ silent: true });
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refresh]);

  const tags = useMemo(() => collectTags(characters), [characters]);
  const stats = useMemo(() => summarizeWall(characters), [characters]);
  const visible = useMemo(
    () => filterAndSortCharacters(characters, { sort, filter, tag }),
    [characters, sort, filter, tag],
  );
  const filtersActive = hasActiveFilter({ filter, tag });
  const editInitial = useMemo(
    () => (editTarget ? formFromMeta(editTarget.meta) : undefined),
    [editTarget],
  );

  // 选中的标签被删掉后回落到第一个标签；标签全没了就退回「全部」，避免筛选卡在空结果。
  useEffect(() => {
    if (tag !== null && !tags.includes(tag)) setTag(tags[0] ?? null);
    if (filter === 'tag' && tags.length === 0) setFilter('all');
  }, [tags, tag, filter]);

  const clearFilters = (): void => {
    setFilter('all');
    setTag(null);
  };

  const chooseFilter = (next: HomeFilter): void => {
    setFilter(next);
    if (next === 'tag') {
      if (tag === null) setTag(tags[0] ?? null);
    } else {
      setTag(null);
    }
  };

  const openDataRoot = async (): Promise<void> => {
    try {
      unwrap(await getQws().app.openDataRoot());
    } catch (caught) {
      toast(`无法打开数据目录：${errorMessage(caught)}`, 'error', 5000);
    }
  };

  /** R5：只读地把坏目录显示在文件管理器中，不做任何修复或写回。 */
  const revealFailure = async (failure: CharacterFailure): Promise<void> => {
    try {
      unwrap(await getQws().characters.revealFolder(failure.folder));
    } catch (caught) {
      toast(`无法打开角色目录：${errorMessage(caught)}`, 'error', 5000);
    }
  };

  const openWorkspace = useCallback(
    async (characterId: string): Promise<void> => {
      // R6 / R7：先落盘，失败则中止，不丢当前修改。
      const saved = await characterActions.forceSave();
      if (!saved) {
        toast('当前角色保存失败，已取消打开；请先在状态条重试保存。', 'error', 6000);
        return;
      }
      navigate(`/character/${characterId}/workspace`);
    },
    [navigate],
  );

  const openCreateDialog = (prefill = ''): void => {
    setFormError(null);
    setCreateInitial({ ...EMPTY_CHARACTER_FORM, name: prefill.trim() });
    setCreateOpen(true);
  };

  const quickCreate = async (): Promise<void> => {
    const name = quickName.trim();
    if (!name) {
      toast('请输入角色名', 'warning');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      // 若还有打开中的角色，先落盘；失败则不建新角色，避免带着未保存修改离开。
      const saved = await characterActions.forceSave();
      if (!saved) {
        toast('当前角色保存失败，已取消新建；请先在状态条重试保存。', 'error', 6000);
        return;
      }
      const bundle = unwrap(await getQws().characters.create({ name }));
      invalidateSearchCache();
      setQuickName('');
      toast('角色已创建', 'success');
      navigate(`/character/${bundle.meta.id}/workspace`);
    } catch (caught) {
      toast(`创建失败：${errorMessage(caught)}`, 'error', 5000);
    } finally {
      setBusy(false);
    }
  };

  const submitCreate = async (values: CharacterFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      const saved = await characterActions.forceSave();
      if (!saved) {
        setFormError('当前角色保存失败，已取消新建；请先在状态条重试保存。');
        return;
      }
      const bundle = unwrap(await getQws().characters.create(formToCreateInput(values)));
      invalidateSearchCache();
      setCreateOpen(false);
      toast('角色已创建', 'success');
      navigate(`/character/${bundle.meta.id}/workspace`);
    } catch (caught) {
      setFormError(`创建失败：${errorMessage(caught)}`);
    } finally {
      setSubmitting(false);
    }
  };

  const beginEdit = async (character: CharacterSummary): Promise<void> => {
    try {
      const state = useCharacterStore.getState();
      if (state.characterId === character.id) {
        const saved = await characterActions.forceSave();
        if (!saved) {
          toast('当前角色保存失败，已取消编辑；请先在状态条重试保存。', 'error', 6000);
          return;
        }
      }
      const bundle = unwrap(await getQws().characters.load(character.id));
      setFormError(null);
      setEditTarget({ characterId: character.id, meta: bundle.meta, doc: bundle.doc });
    } catch (caught) {
      toast(`读取角色失败：${errorMessage(caught)}`, 'error', 6000);
    }
  };

  const submitEdit = async (values: CharacterFormValues): Promise<void> => {
    if (!editTarget) return;
    const patch = formToMetaPatch(values);
    if (!patch.name) {
      setFormError('角色名不能为空');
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
        // 当前打开的角色走 store，保证自动保存 / 内存状态一致（不绕过 P0 的落盘链路）。
        if (!characterActions.setMeta(patch)) throw new Error('角色名不能为空');
        const saved = await characterActions.forceSave();
        if (!saved) {
          throw new Error(useCharacterStore.getState().saveError ?? '保存失败');
        }
      } else {
        // 未打开的角色：读最新文档后只合并元信息，避免覆盖画布。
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
      toast('角色信息已保存', 'success');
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
      toast(`读取角色失败，无法删除：${errorMessage(caught)}`, 'error', 6000);
      return;
    }

    const accepted = await confirm({
      title: `删除角色「${character.name}」`,
      message: deletionMessage(character.name, impact),
      confirmLabel: '删除角色',
      danger: true,
    });
    if (!accepted) return;

    const isCurrent = useCharacterStore.getState().characterId === character.id;
    if (isCurrent) {
      const saved = await characterActions.forceSave();
      if (!saved) {
        toast('当前角色保存失败，已取消删除；请先在状态条重试保存。', 'error', 6000);
        return;
      }
      await characterActions.close();
    }

    try {
      unwrap(await getQws().characters.remove(character.id));
      invalidateSearchCache();
      toast(`已删除角色「${character.name}」`, 'success');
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
        label: '删除角色',
        danger: true,
        onSelect: () => void beginDelete(character),
      },
    ]);
  };

  const errorPanel = (
    <div className="qws-error-panel" role="alert">
      <div className="qws-error-panel__title">角色列表读取失败</div>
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
          <h1 className="qws-rolewall__title">角色墙</h1>
          <p className="qws-rolewall__hint">
            {status === 'ready'
              ? `共 ${stats.total} 个角色 · ${stats.unfinished} 个没拆完 · ${stats.unarchived} 个有未归档${
                  failures.length > 0 ? ` · ${failures.length} 个目录读取失败` : ''
                }`
              : '本地单人使用的角色拆解工作台'}
          </p>
        </div>
        <div className="qws-home__form qws-rolewall__quick">
          <Input
            value={quickName}
            placeholder="输入角色名，回车快速新建"
            aria-label="快速新建角色名"
            onChange={(event) => setQuickName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                if (isImeEnter(event)) return;
                event.preventDefault();
                void quickCreate();
              }
            }}
          />
          <Button variant="secondary" onClick={() => void quickCreate()} disabled={busy}>
            {busy ? '创建中…' : '快速新建'}
          </Button>
          <Button variant="ghost" onClick={() => openCreateDialog(quickName)}>
            填写更多信息
          </Button>
        </div>
      </header>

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
                  className={`qws-chip${filter === option.value ? ' is-active' : ''}`}
                  aria-pressed={filter === option.value}
                  disabled={option.value === 'tag' && tags.length === 0 && filter !== 'tag'}
                  title={
                    option.value === 'tag' && tags.length === 0 ? '还没有任何角色标签' : undefined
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
                value={filter === 'tag' ? (tag ?? '') : ''}
                disabled={tags.length === 0}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value) {
                    setTag(value);
                    setFilter('tag');
                  } else {
                    setTag(null);
                    if (filter === 'tag') setFilter('all');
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
                value={sort}
                onChange={(event) => setSort(event.target.value as HomeSort)}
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
            <Button variant="primary" onClick={() => openCreateDialog()}>
              <Plus size={14} aria-hidden="true" />
              新建角色
            </Button>
          </div>

          {failures.length > 0 && (
            <section className="qws-rolewall__failures" aria-label="读取失败的角色目录">
              <div className="qws-rolewall__failures-head">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>
                  有 {failures.length} 个角色目录读取失败，未显示在角色墙。应用没有修改这些文件；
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
              <span>刷新角色列表失败：{error}</span>
              <Button variant="ghost" size="sm" onClick={() => void refresh()}>
                重试
              </Button>
            </div>
          )}

          {status === 'loading' && characters.length === 0 && (
            <div className="qws-loading">正在加载角色…</div>
          )}

          {status === 'ready' && characters.length === 0 && (
            <div className="qws-rolewall__empty">
              <EmptyState
                title="还没有角色"
                description="新建一个，开始拆解。数据会保存为本地文件。"
                action={
                  <Button variant="primary" onClick={() => openCreateDialog()}>
                    新建角色
                  </Button>
                }
              />
            </div>
          )}

          {characters.length > 0 && visible.length === 0 && (
            <div className="qws-rolewall__empty">
              <EmptyState
                title="没有符合条件的角色"
                description="换一个筛选条件，或清除筛选看看全部角色。"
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
              {visible.map((character) => (
                <RoleCard
                  key={character.id}
                  character={character}
                  isCurrent={character.id === currentCharacterId}
                  onOpen={() => void openWorkspace(character.id)}
                  onMenu={(event) => openMenu(event, character)}
                />
              ))}
            </div>
          )}
        </>
      )}

      <CharacterFormDialog
        open={createOpen}
        mode="create"
        initial={createInitial}
        submitting={submitting}
        error={formError}
        existing={characters}
        onOpenChange={(next) => {
          if (!submitting) {
            setCreateOpen(next);
            if (!next) setFormError(null);
          }
        }}
        onSubmit={(values) => void submitCreate(values)}
      />

      <CharacterFormDialog
        open={editTarget !== null}
        mode="edit"
        initial={editInitial}
        submitting={submitting}
        error={formError}
        existing={characters}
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

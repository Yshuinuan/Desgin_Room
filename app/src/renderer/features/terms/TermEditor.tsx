/**
 * 词条详情 / 编辑（R4–R9）：
 * - 本地 400ms 防抖保存队列；切换 / 新建 / 删除前先 flush，保存失败保留输入；
 * - 名称前端预检（NFKC + 去空格 + 忽略大小写），最终以主进程复核为准；
 * - 参考图走 terms.importImage；引用位置来自 terms.references（损坏目录时显示「引用统计不完整」）；
 * - 有引用时禁止删除；删除前二次确认。
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { AlertTriangle, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';

import type { TermReferencesResult } from '../../../shared/ipc';
import type { Term, TermWithStats } from '../../../shared/types';
import {
  confirm,
  termActions,
  toast,
  useTerms,
} from '../../stores';
import { Button, Field, Input, Select, Tag, Textarea } from '../../ui';
import { TermImages } from './TermImages';
import { TermReferenceList } from './TermReferenceList';
import { useTermKindCatalog } from './useTermKindCatalog';
import { useWindowFocus } from './useTermHooks';
import {
  createDraftHasContent,
  draftSignature,
  draftToInput,
  emptyDraft,
  isEmptyTerm,
  resolveTermKind,
  termToDraft,
  termToDraftSignature,
  validateTermKindSelection,
  validateTermName,
  type TermDraft,
} from './termLogic';
import './terms.css';

const SAVE_DEBOUNCE_MS = 400;

export type TermEditorFlushResult = { ok: true; termId: string | null } | { ok: false; error: string };

export interface TermEditorHandle {
  /** 落盘（新建模式则创建）并返回最终词条 id；失败返回 ok:false，调用方必须取消切换。 */
  flush(): Promise<TermEditorFlushResult>;
  hasPending(): boolean;
  /** 删除前调用：丢弃本地未保存内容，避免删除后又保存出 NOT_FOUND。 */
  cancelPending(): void;
}

export interface TermEditorProps {
  /** null = 新建模式。 */
  term: TermWithStats | null;
  onCreated(termId: string): void;
  onDeleted(termId: string): void;
  /** 仅 P3d TermsPage 使用：词条改名后刷新图库归属（不影响 P1 选择器）。 */
  onRenamed?(term: Term): void;
}

type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface ReferenceView {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data: TermReferencesResult | null;
  error: string | null;
  incomplete: boolean;
}

const IDLE_REFERENCES: ReferenceView = {
  status: 'idle',
  data: null,
  error: null,
  incomplete: false,
};

export const TermEditor = forwardRef<TermEditorHandle, TermEditorProps>(function TermEditor(
  { term, onCreated, onDeleted, onRenamed },
  ref,
) {
  const terms = useTerms();
  const termsRef = useRef(terms);
  termsRef.current = terms;
  const kindData = useTermKindCatalog();
  const catalogRef = useRef(kindData.catalog);
  catalogRef.current = kindData.catalog;

  const [draft, setDraft] = useState<TermDraft>(() => (term ? termToDraft(term) : emptyDraft()));
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const termRef = useRef(term);
  termRef.current = term;

  const [savedSignature, setSavedSignature] = useState(() =>
    term ? termToDraftSignature(term) : draftSignature(emptyDraft()),
  );
  const savedSignatureRef = useRef(savedSignature);
  savedSignatureRef.current = savedSignature;

  const [status, setStatus] = useState<SaveStatus>(term ? 'saved' : 'idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [createAttempted, setCreateAttempted] = useState(false);
  const [references, setReferences] = useState<ReferenceView>(IDLE_REFERENCES);
  const [deleting, setDeleting] = useState(false);

  const timerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const suppressUnmountFlushRef = useRef(false);

  const dirty = term
    ? draftSignature(draft) !== savedSignature
    : createDraftHasContent(draft);

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const applySaveFailure = useCallback((message: string): void => {
    setStatus('error');
    setSaveError(message);
  }, []);

  /**
   * 串行保存：先等上一步 IPC，再按「当时的草稿」落盘；若保存期间又改了内容，
   * 成功后会重新排一次 400ms 防抖。返回的 Promise 在落盘成功 / 失败时 resolve。
   */
  const flush = useCallback(async (): Promise<TermEditorFlushResult> => {
    clearTimer();
    let outcome: TermEditorFlushResult = { ok: false, error: '保存失败' };

    const run = async (): Promise<void> => {
      const currentTerm = termRef.current;
      const currentDraft = draftRef.current;

      if (!currentTerm) {
        if (!createDraftHasContent(currentDraft)) {
          outcome = { ok: true, termId: null };
          return;
        }
        const validation = validateTermName(currentDraft.name, termsRef.current);
        if (!validation.ok) {
          setCreateAttempted(true);
          applySaveFailure(validation.message);
          outcome = { ok: false, error: validation.message };
          return;
        }
        const kindValidation = validateTermKindSelection(
          currentDraft.kind,
          catalogRef.current,
        );
        if (!kindValidation.ok) {
          applySaveFailure(kindValidation.message);
          outcome = { ok: false, error: kindValidation.message };
          return;
        }
        setStatus('saving');
        setSaveError(null);
        try {
          const result = await termActions.create(draftToInput(currentDraft));
          if (!result.ok) {
            applySaveFailure(result.error.message);
            outcome = { ok: false, error: result.error.message };
            return;
          }
          setSavedSignature(termToDraftSignature(result.data.term));
          setStatus('saved');
          toast(`词条「${result.data.term.name}」已创建`, 'success', 3000);
          outcome = { ok: true, termId: result.data.term.id };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          applySaveFailure(message);
          outcome = { ok: false, error: message };
        }
        return;
      }

      if (draftSignature(currentDraft) === savedSignatureRef.current) {
        setStatus('saved');
        outcome = { ok: true, termId: currentTerm.id };
        return;
      }

      const validation = validateTermName(currentDraft.name, termsRef.current, currentTerm.id);
      if (!validation.ok) {
        applySaveFailure(validation.message);
        outcome = { ok: false, error: validation.message };
        return;
      }
      const kindValidation = validateTermKindSelection(
        currentDraft.kind,
        catalogRef.current,
      );
      if (!kindValidation.ok) {
        applySaveFailure(kindValidation.message);
        outcome = { ok: false, error: kindValidation.message };
        return;
      }

      setStatus('saving');
      setSaveError(null);
      try {
        const result = await termActions.update(currentTerm.id, draftToInput(currentDraft));
        if (!result.ok) {
          applySaveFailure(result.error.message);
          outcome = { ok: false, error: result.error.message };
          return;
        }
        const nextSignature = termToDraftSignature(result.data.term);
        savedSignatureRef.current = nextSignature;
        setSavedSignature(nextSignature);
        if (result.data.term.name !== currentTerm.name) {
          onRenamed?.(result.data.term);
        }
        const stillDirty = draftSignature(draftRef.current) !== nextSignature;
        if (stillDirty) {
          setStatus('dirty');
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            void flushRef.current();
          }, SAVE_DEBOUNCE_MS);
        } else {
          setStatus('saved');
        }
        outcome = { ok: true, termId: currentTerm.id };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        applySaveFailure(message);
        outcome = { ok: false, error: message };
      }
    };

    saveChainRef.current = saveChainRef.current.then(run, run);
    await saveChainRef.current;
    return outcome;
  }, [applySaveFailure, clearTimer, onRenamed]);

  const flushRef = useRef(flush);
  flushRef.current = flush;

  const scheduleSave = useCallback((): void => {
    setStatus('dirty');
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flushRef.current();
    }, SAVE_DEBOUNCE_MS);
  }, [clearTimer]);

  const changeDraft = useCallback(
    (patch: Partial<TermDraft>): void => {
      setDraft((previous) => {
        const next = { ...previous, ...patch };
        draftRef.current = next;
        return next;
      });
      if (termRef.current) {
        setSaveError(null);
        scheduleSave();
      } else {
        setSaveError(null);
        setStatus('idle');
      }
    },
    [scheduleSave],
  );

  const loadReferences = useCallback(async (): Promise<void> => {
    const currentTerm = termRef.current;
    if (!currentTerm) {
      setReferences(IDLE_REFERENCES);
      return;
    }
    setReferences({ status: 'loading', data: null, error: null, incomplete: false });
    try {
      const result = await termActions.references(currentTerm.id);
      if (!result.ok) {
        setReferences({
          status: 'error',
          data: null,
          error: result.error.message,
          incomplete: result.error.code === 'VALIDATION_ERROR',
        });
        return;
      }
      setReferences({ status: 'ready', data: result.data, error: null, incomplete: false });
    } catch (error) {
      setReferences({
        status: 'error',
        data: null,
        error: error instanceof Error ? error.message : String(error),
        incomplete: false,
      });
    }
  }, []);

  useEffect(() => {
    if (!term) {
      setReferences(IDLE_REFERENCES);
      return;
    }
    void loadReferences();
  }, [term?.id, loadReferences]); // eslint-disable-line react-hooks/exhaustive-deps

  // 窗口重新聚焦时只重算引用位置（R13），不重扫词条本身。
  useWindowFocus(() => {
    if (termRef.current) void loadReferences();
  });

  useEffect(() => {
    return () => {
      clearTimer();
      // 只对已有词条做卸载兜底保存；新建草稿不自动创建，避免半截名字变成垃圾词条。
      if (termRef.current && !suppressUnmountFlushRef.current) {
        void flushRef.current();
      }
    };
  }, [clearTimer]);

  useImperativeHandle(
    ref,
    () => ({
      flush,
      hasPending(): boolean {
        const currentTerm = termRef.current;
        const currentDraft = draftRef.current;
        return currentTerm
          ? draftSignature(currentDraft) !== savedSignatureRef.current
          : createDraftHasContent(currentDraft);
      },
      cancelPending(): void {
        suppressUnmountFlushRef.current = true;
        clearTimer();
      },
    }),
    [clearTimer, flush],
  );

  const nameValidation = validateTermName(draft.name, terms, term?.id);
  const showNameError =
    !nameValidation.ok &&
    (nameValidation.reason === 'duplicate' ||
      Boolean(term) ||
      createAttempted ||
      draft.name.trim().length > 0);
  const kindValidation = validateTermKindSelection(draft.kind, kindData.catalog);
  const kindOption = resolveTermKind(kindData.catalog, draft.kind);
  const kindMissing = draft.kind.length > 0 && !kindData.catalog.byId.has(draft.kind);
  const draftEmpty = isEmptyTerm({
    summary: draft.summary,
    points: draft.pointsText.split(/\r?\n/),
  });

  const referenceCount = references.data?.count ?? term?.referenceCount ?? 0;
  const deleteBlocked = Boolean(term) && references.status === 'ready' && referenceCount > 0;

  const saveStatusText = ((): string => {
    if (!term) {
      if (status === 'saving') return '创建中…';
      if (status === 'saved') return '已创建';
      if (status === 'error') return '创建失败';
      return '尚未创建';
    }
    if (status === 'saving') return '保存中…';
    if (status === 'error') return '保存失败';
    if (status === 'dirty') return '未保存';
    if (status === 'idle') return '未保存';
    return '已保存';
  })();

  const handleCreate = async (): Promise<void> => {
    const result = await flush();
    if (!result.ok) return;
    if (result.termId) onCreated(result.termId);
  };

  const handleDelete = async (): Promise<void> => {
    if (!term) return;
    if (references.status === 'ready' && referenceCount > 0) {
      toast(`还有 ${referenceCount} 处引用，先把画布上的词条卡删掉才能删除词条。`, 'warning', 5000);
      return;
    }
    const confirmed = await confirm({
      title: '删除词条',
      message: `确定删除「${term.name}」？词条 JSON 会删除；只被它使用的参考图也会一并清理。此操作不可恢复。`,
      confirmLabel: '删除',
      cancelLabel: '取消',
      danger: true,
    });
    if (!confirmed) return;

    suppressUnmountFlushRef.current = true;
    clearTimer();
    setDeleting(true);
    try {
      const result = await termActions.remove(term.id);
      if (!result.ok) {
        setDeleting(false);
        suppressUnmountFlushRef.current = false;
        toast(result.error.message, 'error', 6000);
        void loadReferences();
        return;
      }
      toast(`已删除词条「${term.name}」`, 'success');
      onDeleted(term.id);
    } catch (error) {
      setDeleting(false);
      suppressUnmountFlushRef.current = false;
      toast(`删除失败：${error instanceof Error ? error.message : String(error)}`, 'error', 6000);
    }
  };

  return (
    <div className="qws-term-editor">
      <header className="qws-term-editor__header">
        <div className="qws-term-editor__heading">
          <div className="qws-term-editor__eyebrow">{term ? '编辑词条' : '新建词条'}</div>
          <h2 className="qws-term-editor__title">{term ? term.name : draft.name.trim() || '新词条'}</h2>
          <div className="qws-term-editor__subline">
            {term ? (
              <Tag title={`${kindOption.groupName} · ${kindOption.label}`}>
                {kindOption.label}
              </Tag>
            ) : (
              <Tag title={`${kindOption.groupName} · ${kindOption.label}`}>
                类型「{kindOption.label}」
              </Tag>
            )}
            <span className={`qws-term-editor__save-state is-${status}`}>{saveStatusText}</span>
            {term && (
              <span className="qws-term-editor__timestamps">
                创建 {formatTime(term.createdAt)} · 更新 {formatTime(term.updatedAt)}
              </span>
            )}
          </div>
        </div>
        <div className="qws-term-editor__actions">
          {!term ? (
            <Button
              variant="primary"
              disabled={status === 'saving' || !nameValidation.ok}
              onClick={() => void handleCreate()}
            >
              <Plus size={14} aria-hidden="true" />
              创建词条
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={status === 'saving' || !dirty}
              onClick={() => void flush()}
            >
              <Save size={14} aria-hidden="true" />
              立即保存
            </Button>
          )}
        </div>
      </header>

      {saveError && (
        <div className="qws-term-editor__error" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{saveError}</span>
          <Button size="sm" variant="ghost" onClick={() => void flush()}>
            <RefreshCw size={12} aria-hidden="true" />
            重试保存
          </Button>
        </div>
      )}

      {draftEmpty && (
        <div className="qws-term-editor__notice">
          空词条：还没有一句话和要点。空词条可以存在、也可以被引用，之后随时回来补。
        </div>
      )}

      <div className="qws-term-editor__fields">
        <div className="qws-term-editor__row">
          <Field
            label="名称（必填）"
            htmlFor="term-name"
            error={showNameError && !nameValidation.ok ? nameValidation.message : undefined}
            hint="全局唯一：忽略大小写、全半角和首尾空格。"
          >
            <Input
              id="term-name"
              value={draft.name}
              autoFocus={!term}
              invalid={showNameError && !nameValidation.ok}
              placeholder="例如：袴"
              onChange={(event) => changeDraft({ name: event.target.value })}
            />
          </Field>

          <Field
            label="类型"
            htmlFor="term-kind"
            hint="按品类分组；一条词条只属于一组"
            error={!kindValidation.ok ? kindValidation.message : undefined}
          >
            <Select
              id="term-kind"
              value={draft.kind}
              aria-invalid={!kindValidation.ok || undefined}
              onChange={(event) =>
                changeDraft({ kind: event.target.value as TermDraft['kind'] })
              }
            >
              {kindMissing && (
                <option value={draft.kind}>{`已删除类型：${draft.kind}`}</option>
              )}
              {kindData.catalog.groups.map((group) => (
                <optgroup key={group.id} label={group.name}>
                  {group.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
        </div>

        <Field
          label="别名"
          htmlFor="term-aliases"
          hint="多个用逗号分隔；英文名放这里，导出 prompt 时优先使用。"
        >
          <Input
            id="term-aliases"
            value={draft.aliasesText}
            placeholder="例如：hakama, はかま"
            onChange={(event) => changeDraft({ aliasesText: event.target.value })}
          />
        </Field>

        <Field label="一句话" htmlFor="term-summary" hint="它是什么，一句话。">
          <Textarea
            id="term-summary"
            rows={2}
            value={draft.summary}
            placeholder="例如：和服的下装，分裤裙与马乘袴。"
            onChange={(event) => changeDraft({ summary: event.target.value })}
          />
        </Field>

        <Field
          label="要点"
          htmlFor="term-points"
          hint="一行一条；保存时自动去掉完全空行。空词条判断以最终保存结果为准。"
        >
          <Textarea
            id="term-points"
            rows={8}
            value={draft.pointsText}
            placeholder={'拆解经验、注意点、画法提示……\n一行一条'}
            onChange={(event) => changeDraft({ pointsText: event.target.value })}
          />
        </Field>

        <TermImages
          images={draft.images}
          onChange={(images) => changeDraft({ images })}
        />
      </div>

      {term && (
        <>
          <section className="qws-term-editor__section">
            <div className="qws-term-editor__section-title">引用位置</div>
            {references.status === 'ready' && references.data ? (
              <TermReferenceList
                count={references.data.count}
                references={references.data.references}
                emptyText="还没有任何画布引用，可以删除这个词条。"
              />
            ) : (
              <>
                <div className="qws-term-refs__summary">
                  引用 <strong>{referenceCount}</strong> 次
                </div>
                <p className="qws-term-editor__muted">
                  {references.status === 'loading'
                    ? '正在统计引用位置…'
                    : references.incomplete
                      ? '引用统计不完整：有角色文档无法读取。删除时主进程仍会复核。'
                      : `引用统计暂不可用：${references.error ?? '未知错误'}`}
                </p>
                {references.status === 'error' && (
                  <Button size="sm" variant="ghost" onClick={() => void loadReferences()}>
                    重新统计
                  </Button>
                )}
              </>
            )}
          </section>

          <section className="qws-term-editor__danger">
            <div>
              <div className="qws-term-editor__danger-title">删除词条</div>
              <p className="qws-term-editor__muted">
                {deleteBlocked
                  ? `还有 ${referenceCount} 处引用，不能删除；先把画布上的词条卡删掉。`
                  : '无引用时可以删除；会二次确认，删除后不可恢复。'}
              </p>
            </div>
            <Button
              variant="danger"
              size="sm"
              disabled={deleting || deleteBlocked}
              onClick={() => void handleDelete()}
            >
              <Trash2 size={13} aria-hidden="true" />
              {deleting ? '删除中…' : '删除词条'}
            </Button>
          </section>
        </>
      )}

      {!term && (
        <p className="qws-term-editor__create-hint">
          只填名称即可创建；创建后可以继续补一句话、要点和参考图。
        </p>
      )}
    </div>
  );
});

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

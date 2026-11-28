/**
 * 画布插入词条弹层（R11，签名由任务书固定）：
 * 搜索已有词条并回调 `onPick(termId)`；也可直接输入名称新建（类型默认角色组 other，
 * 可由调用方传 `defaultKindId` 指定品类组），重名时提示并可直接选中已有词条。
 * 键盘 ↑↓ + Enter 选择，Esc 关闭（Modal 负责）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';

import type { TermWithStats } from '../../../shared/types';
import { termActions, toast, useTerms, useTermStatus, useTermStore } from '../../stores';
import { Button, Input, Modal, Tag, isImeEnter } from '../../ui';
import {
  defaultTermKindId,
  filterAndSortTerms,
  nextKeyboardIndex,
  resolveTermKind,
  termKindLabel,
  validateTermKindSelection,
  validateTermName,
} from './termLogic';
import { useTermKindCatalog } from './useTermKindCatalog';
import './terms.css';

export interface TermPickerDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  onPick(termId: string): void;
  /**
   * P3c/P6c：新建词条时的默认类型（可选，不传保持旧行为 = 角色组 other）。
   * 可传收藏品 `meta.kindId`（如 `scene`，解析成该组 other），也可传具体
   * `termKinds[].id`；未知值回落 `other`。
   */
  defaultKindId?: string;
}

function duplicateTermId(errorDetail: unknown): string | null {
  if (errorDetail && typeof errorDetail === 'object') {
    const detail = errorDetail as { termId?: unknown };
    if (typeof detail.termId === 'string') return detail.termId;
  }
  return null;
}

export function TermPickerDialog({
  open,
  onOpenChange,
  onPick,
  defaultKindId,
}: TermPickerDialogProps) {
  const terms = useTerms();
  const status = useTermStatus();
  const kindData = useTermKindCatalog();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [newName, setNewName] = useState('');
  const [newKindId, setNewKindId] = useState('other');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<TermWithStats | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const results = useMemo(
    () =>
      filterAndSortTerms(
        terms,
        { query, kind: { scope: 'all' }, emptyOnly: false, sort: 'recent' },
        kindData.catalog,
      ),
    [terms, query, kindData.catalog],
  );

  const trimmedNewName = newName.trim();
  const liveValidation = trimmedNewName ? validateTermName(trimmedNewName, terms) : null;
  const newKindOption = resolveTermKind(kindData.catalog, newKindId);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setNewName('');
    setCreating(false);
    setCreateError(null);
    setDuplicate(null);
    const currentStatus = useTermStore.getState().status;
    if (currentStatus === 'idle' || currentStatus === 'error') {
      void termActions.load();
    }
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  // 品类配置加载 / 改名 / 调用方换收藏品品类后，更新新建默认类型。
  useEffect(() => {
    if (!open) return;
    setNewKindId(defaultTermKindId(kindData.catalog, defaultKindId));
  }, [open, kindData.catalog, defaultKindId]);

  useEffect(() => {
    if (activeIndex >= results.length) setActiveIndex(results.length > 0 ? 0 : -1);
  }, [activeIndex, results.length]);

  useEffect(() => {
    if (activeIndex < 0) return;
    rowRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const close = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  const pick = useCallback(
    (termId: string) => {
      onPick(termId);
      close();
    },
    [close, onPick],
  );

  const createNew = async (): Promise<void> => {
    if (creating) return;
    const validation = validateTermName(trimmedNewName, terms);
    if (!validation.ok) {
      setCreateError(validation.message);
      if (validation.reason === 'duplicate' && validation.existing) {
        setDuplicate(validation.existing);
      }
      return;
    }
    const kindValidation = validateTermKindSelection(newKindId, kindData.catalog);
    if (!kindValidation.ok) {
      setCreateError(kindValidation.message);
      return;
    }

    setCreating(true);
    setCreateError(null);
    setDuplicate(null);
    try {
      const result = await termActions.create({
        name: trimmedNewName,
        kind: kindValidation.kindId,
      });
      if (result.ok) {
        toast(`已创建词条「${result.data.term.name}」，其余字段可在词条库补充。`, 'success', 4000);
        pick(result.data.term.id);
        return;
      }
      if (result.error.code === 'DUPLICATE_NAME') {
        const existingId = duplicateTermId(result.error.detail);
        const existing =
          (existingId ? termActions.getById(existingId) : undefined) ??
          termActions.getByNormalizedName(trimmedNewName);
        setDuplicate(existing ?? null);
        setCreateError(existing ? `已有词条「${existing.name}」` : result.error.message);
        void termActions.refresh();
        return;
      }
      setCreateError(result.error.message);
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : String(error));
    } finally {
      setCreating(false);
    }
  };

  const createHint = duplicate ?? (liveValidation?.ok === false && liveValidation.existing ? liveValidation.existing : null);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="插入词条" width={560}>
      <div className="qws-term-picker">
        <label className="qws-term-picker__search">
          <Search size={14} aria-hidden="true" />
          <Input
            ref={searchRef}
            value={query}
            placeholder="搜索名称、别名、一句话、要点"
            aria-label="搜索词条"
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (isImeEnter(event)) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((current) => nextKeyboardIndex(current, 1, results.length));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((current) => nextKeyboardIndex(current, -1, results.length));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const target = results[activeIndex] ?? results[0];
                if (target) pick(target.id);
              }
            }}
          />
        </label>

        <div className="qws-term-picker__list" role="listbox" aria-label="词条列表">
          {status === 'loading' && terms.length === 0 ? (
            <div className="qws-term-picker__state">正在加载词条…</div>
          ) : status === 'error' && terms.length === 0 ? (
            <div className="qws-term-picker__state qws-term-picker__state--error">
              <span>词条读取失败</span>
              <Button size="sm" variant="ghost" onClick={() => void termActions.load()}>
                重试
              </Button>
            </div>
          ) : results.length === 0 ? (
            <div className="qws-term-picker__state">
              {terms.length === 0 ? '还没有词条，直接在下方输入名称新建。' : '没有匹配的词条。'}
            </div>
          ) : (
            results.map((term, index) => (
              <button
                key={term.id}
                ref={(element) => {
                  rowRefs.current[index] = element;
                }}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`qws-term-picker__row${index === activeIndex ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => pick(term.id)}
              >
                <span className="qws-term-picker__row-main">
                  <span className="qws-term-picker__row-title">
                    <span className="qws-term-picker__row-name">{term.name}</span>
                    <Tag
                      title={`${resolveTermKind(kindData.catalog, term.kind).groupName} · ${termKindLabel(
                        term.kind,
                        kindData.catalog,
                      )}`}
                    >
                      {termKindLabel(term.kind, kindData.catalog)}
                    </Tag>
                  </span>
                  {term.summary.trim() && (
                    <span className="qws-term-picker__row-summary">{term.summary}</span>
                  )}
                </span>
                {term.referenceCount > 0 && (
                  <span className="qws-term-picker__row-count">引用 {term.referenceCount}</span>
                )}
              </button>
            ))
          )}
        </div>

        <div className="qws-term-picker__create">
          <div className="qws-term-picker__create-title">新建词条</div>
          <div className="qws-term-picker__create-row">
            <Input
              value={newName}
              placeholder="输入词条名称"
              aria-label="新词条名称"
              invalid={Boolean(createHint || createError)}
              onChange={(event) => {
                setNewName(event.target.value);
                setCreateError(null);
                setDuplicate(null);
              }}
              onKeyDown={(event) => {
                if (isImeEnter(event)) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (createHint) pick(createHint.id);
                  else void createNew();
                }
              }}
            />
            <Button
              variant="primary"
              size="sm"
              disabled={creating || trimmedNewName.length === 0}
              onClick={() => {
                if (createHint) pick(createHint.id);
                else void createNew();
              }}
            >
              <Plus size={13} aria-hidden="true" />
              {creating ? '创建中…' : createHint ? '选中已有' : '新建并插入'}
            </Button>
          </div>
          {createHint ? (
            <div className="qws-term-picker__hint qws-term-picker__hint--warning">
              已有词条「{createHint.name}」，可直接选中它，或换个名字。
            </div>
          ) : createError ? (
            <div className="qws-term-picker__hint qws-term-picker__hint--error">{createError}</div>
          ) : (
            <div className="qws-term-picker__hint">
              只填名称即可；类型默认「{newKindOption.groupName} · {newKindOption.label}」，其余字段去词条库补。
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

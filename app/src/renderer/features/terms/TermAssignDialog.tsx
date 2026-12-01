/**
 * 图库归类弹层（08 R5）：可搜词条、多选（单张图）或单选取一个（批量归类），
 * 可「＋新建词条」并自动选中。不改 P1 的 TermPickerDialog 签名。
 */

import { useEffect, useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';

import type { TermWithStats } from '../../../shared/types';
import { termActions, toast, useTerms } from '../../stores';
import { Button, Checkbox, Input, Modal, Select, Tag, isImeEnter } from '../../ui';
import { useTermKindCatalog } from './useTermKindCatalog';
import { filterGalleryTerms } from './galleryModel';
import {
  defaultTermKindId,
  resolveTermKind,
  validateTermKindSelection,
  validateTermName,
} from './termLogic';
import './terms.css';

export interface TermAssignDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** 本次归类的图片数（只用于标题文案）。 */
  imageCount: number;
  /** 每词条已有图数（P0d library 算）；新词条 0。 */
  imageCountByTerm: Map<string, number>;
  /** multi = 单张图可归多个词条；single = 批量待归类只归一个词条。 */
  mode: 'multi' | 'single';
  /** 返回 true 表示归类成功，由父组件关闭弹层并刷新。 */
  onConfirm(termIds: string[]): Promise<boolean>;
}

export function TermAssignDialog({
  open,
  onOpenChange,
  imageCount,
  imageCountByTerm,
  mode,
  onConfirm,
}: TermAssignDialogProps) {
  const terms = useTerms();
  const kindData = useTermKindCatalog();
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKindId, setNewKindId] = useState('other');
  const [createError, setCreateError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<TermWithStats | null>(null);

  const results = useMemo(() => filterGalleryTerms(terms, query, 100), [terms, query]);
  const newNameValidation = newName.trim() ? validateTermName(newName, terms) : null;
  const newKindOption = resolveTermKind(kindData.catalog, newKindId);
  const createHint =
    duplicate ??
    (newNameValidation?.ok === false && newNameValidation.existing
      ? newNameValidation.existing
      : null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIds(new Set());
    setSubmitting(false);
    setCreating(false);
    setNewOpen(false);
    setNewName('');
    setNewKindId(defaultTermKindId(kindData.catalog));
    setCreateError(null);
    setDuplicate(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // 词条列表刷新 / 品类配置加载后，保证新建默认类型仍合法。
  useEffect(() => {
    if (!open) return;
    setNewKindId(defaultTermKindId(kindData.catalog));
  }, [open, kindData.catalog]);

  const toggleTerm = (termId: string): void => {
    setSelectedIds((previous) => {
      if (mode === 'single') return new Set([termId]);
      const next = new Set(previous);
      if (next.has(termId)) next.delete(termId);
      else next.add(termId);
      return next;
    });
  };

  const createTerm = async (): Promise<void> => {
    if (creating) return;
    const nameValidation = validateTermName(newName, terms);
    if (!nameValidation.ok) {
      setCreateError(nameValidation.message);
      if (nameValidation.reason === 'duplicate' && nameValidation.existing) {
        setDuplicate(nameValidation.existing);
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
    try {
      const result = await termActions.create({ name: nameValidation.name, kind: kindValidation.kindId });
      if (!result.ok) {
        setCreateError(result.error.message);
        if (result.error.code === 'DUPLICATE_NAME') {
          const existing = termActions.getByNormalizedName(newName);
          setDuplicate(existing ?? null);
        }
        return;
      }
      toast(`已创建词条「${result.data.term.name}」`, 'success', 3000);
      setSelectedIds((previous) =>
        mode === 'single' ? new Set([result.data.term.id]) : new Set([...previous, result.data.term.id]),
      );
      setNewOpen(false);
      setNewName('');
      setCreateError(null);
      setDuplicate(null);
      setNewKindId(defaultTermKindId(kindData.catalog));
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : String(error));
    } finally {
      setCreating(false);
    }
  };

  const confirm = async (): Promise<void> => {
    if (submitting || selectedIds.size === 0) return;
    setSubmitting(true);
    try {
      // 成功后由父组件关闭弹层（父组件还要刷新 library / 词条）；
      // 这里不再调用 onOpenChange，避免把「成功」误走成取消提示。
      await onConfirm([...selectedIds]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="归到词条"
      width={620}
      footer={
        <>
          <span className="qws-term-assign__footer-note">
            {imageCount} 张图片 · 已选 {selectedIds.size}
          </span>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={submitting || selectedIds.size === 0}
            onClick={() => void confirm()}
          >
            {submitting ? '归类中…' : selectedIds.size > 0 ? `归到词条（${selectedIds.size}）` : '归到词条'}
          </Button>
        </>
      }
    >
      <div className="qws-term-assign">
        <div className="qws-term-assign__search">
          <Search size={14} aria-hidden="true" />
          <Input
            value={query}
            placeholder="搜索词条名称 / 别名"
            aria-label="搜索要归到的词条"
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>

        <div className="qws-term-assign__list" role={mode === 'multi' ? 'group' : 'radiogroup'}>
          {results.length === 0 ? (
            <div className="qws-term-assign__empty">
              {terms.length === 0 ? '还没有词条，先在下方新建。' : '没有匹配的词条。'}
            </div>
          ) : (
            results.map((term) => {
              const checked = selectedIds.has(term.id);
              const kind = resolveTermKind(kindData.catalog, term.kind);
              return (
                <div
                  key={term.id}
                  className={`qws-term-assign__row${checked ? ' is-selected' : ''}`}
                  role={mode === 'multi' ? 'checkbox' : 'radio'}
                  aria-checked={checked}
                  tabIndex={0}
                  onClick={() => toggleTerm(term.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      toggleTerm(term.id);
                    }
                  }}
                >
                <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                  <Checkbox checked={checked} onChange={() => toggleTerm(term.id)} />
                </span>
                  <span className="qws-term-assign__row-main">
                    <span className="qws-term-assign__row-title">
                      <span className="qws-term-assign__row-name">{term.name}</span>
                      <Tag title={`${kind.groupName} · ${kind.label}`}>{kind.label}</Tag>
                    </span>
                    {term.aliases.length > 0 && (
                      <span className="qws-term-assign__row-alias">
                        别名：{term.aliases.join('，')}
                      </span>
                    )}
                  </span>
                  <span className="qws-term-assign__row-count">
                    已有 {imageCountByTerm.get(term.id) ?? 0} 张图
                  </span>
                </div>
              );
            })
          )}
        </div>

        <div className="qws-term-assign__new">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setNewOpen((value) => !value);
              setCreateError(null);
              setDuplicate(null);
            }}
          >
            <Plus size={13} aria-hidden="true" />
            {newOpen ? '收起新建' : '新建词条'}
          </Button>
          {newOpen && (
            <div className="qws-term-assign__new-form">
              <Input
                value={newName}
                placeholder="新词条名称"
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
                    if (createHint) {
                      setSelectedIds(new Set([createHint.id]));
                      setNewOpen(false);
                    } else {
                      void createTerm();
                    }
                  }
                }}
              />
              <Select
                value={newKindId}
                aria-label="新词条类型"
                onChange={(event) => setNewKindId(event.target.value)}
              >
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
              <Button variant="primary" size="sm" disabled={creating || !newName.trim()} onClick={() => void createTerm()}>
                {creating ? '创建中…' : '创建并选中'}
              </Button>
            </div>
          )}
          {createHint && (
            <div className="qws-term-assign__hint qws-term-assign__hint--warning">
              已有词条「{createHint.name}」，可直接选中它。
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSelectedIds(new Set([createHint.id]));
                  setNewOpen(false);
                }}
              >
                选中已有
              </Button>
            </div>
          )}
          {!createHint && createError && (
            <div className="qws-term-assign__hint qws-term-assign__hint--error">{createError}</div>
          )}
          {newOpen && !createHint && !createError && (
            <div className="qws-term-assign__hint">
              新词条类型默认「{newKindOption.groupName} · {newKindOption.label}」，创建后自动选中。
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

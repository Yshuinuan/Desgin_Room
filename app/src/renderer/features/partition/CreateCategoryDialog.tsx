/** 新建类别弹层（P2）：类型必选、名称必填并查重；创建时复制当前全局模板。 */

import { useEffect, useId, useRef, useState } from 'react';

import {
  ACTION_TYPE_SUGGESTIONS,
  CATEGORY_KIND_LABELS,
  OUTFIT_TYPE_SUGGESTIONS,
} from '../../../shared/constants';
import type { CategoryKind } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { Button, Field, Input, Modal, isImeEnter } from '../../ui';
import { createCategory } from './partitionCommands';
import { CATEGORY_KIND_ORDER, validateCategoryName } from './partitionLogic';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';
import './partition.css';

export function CreateCategoryDialog() {
  const open = usePartitionUiStore((state) => state.createCategoryOpen);
  const templates = usePartitionUiStore((state) => state.templates);
  const doc = useCharacterDoc();
  const [kind, setKind] = useState<CategoryKind>('outfit');
  const [name, setName] = useState('');
  const [typeLabel, setTypeLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    setKind('outfit');
    setName('');
    setTypeLabel('');
    setError(null);
    setSubmitting(false);
    const timer = window.setTimeout(() => nameRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const templateCount =
    templates?.find((template) => template.kind === kind)?.items.length ??
    (kind === 'outfit' ? 10 : 8);
  const suggestions = kind === 'outfit' ? OUTFIT_TYPE_SUGGESTIONS : ACTION_TYPE_SUGGESTIONS;

  const submit = async (): Promise<void> => {
    if (submitting) return;
    if (!doc) {
      setError('角色尚未加载完成');
      return;
    }
    const validation = validateCategoryName(doc.categories, name);
    if (!validation.ok) {
      setError(validation.error);
      nameRef.current?.focus();
      return;
    }
    setSubmitting(true);
    const result = await createCategory({
      kind,
      name: validation.name,
      typeLabel: typeLabel.trim() ? typeLabel.trim() : null,
    });
    setSubmitting(false);
    if (result.ok) partitionUiActions.closeCreateCategory();
    else setError(result.error ?? '创建失败');
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!submitting && !next) partitionUiActions.closeCreateCategory();
      }}
      title="新建类别"
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={() => partitionUiActions.closeCreateCategory()} disabled={submitting}>
            取消
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={submitting}>
            {submitting ? '创建中…' : '创建类别'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="qws-partition-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        onKeyDownCapture={(event) => {
          // 输入法组合期 Enter 是选词，不触发原生表单提交（R3）。
          if (isImeEnter(event)) event.preventDefault();
        }}
      >
        <Field label="类别类型（必选）">
          <div className="qws-partition-segmented" role="group" aria-label="类别类型">
            {CATEGORY_KIND_ORDER.map((option) => (
              <button
                key={option}
                type="button"
                className={`qws-partition-segment${kind === option ? ' is-active' : ''}`}
                aria-pressed={kind === option}
                onClick={() => {
                  setKind(option);
                  setTypeLabel('');
                  setError(null);
                }}
              >
                {CATEGORY_KIND_LABELS[option]}
              </button>
            ))}
          </div>
        </Field>

        <Field label="名称（必填）" htmlFor={`${formId}-name`} error={error ?? undefined}>
          <Input
            id={`${formId}-name`}
            ref={nameRef}
            value={name}
            invalid={Boolean(error)}
            placeholder={kind === 'outfit' ? '例如：巫女服' : '例如：拔刀'}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
          />
        </Field>

        <Field label="类型标签（可空）" htmlFor={`${formId}-type`} hint="来自建议值，也可以自己填">
          <Input
            id={`${formId}-type`}
            value={typeLabel}
            list={listId}
            placeholder={kind === 'outfit' ? '例如：默认 / 战斗 / 幻想' : '例如：站姿 / 战斗 / 情绪'}
            onChange={(event) => setTypeLabel(event.target.value)}
          />
          <datalist id={listId}>
            {suggestions.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
        </Field>

        <p className="qws-partition-hint">
          创建时会复制当前{CATEGORY_KIND_LABELS[kind]}全局模板的 {templateCount} 项；之后改模板不影响这个类别。
          顺序追加到全局章序末尾。
        </p>
      </form>
    </Modal>
  );
}

/** 新建类别弹层（P2c）：从当前品类的 categoryPresets 选预设、名称必填并查重；复制预设当时的清单。 */

import { useEffect, useId, useRef, useState } from 'react';

import {
  ACTION_TYPE_SUGGESTIONS,
  OUTFIT_TYPE_SUGGESTIONS,
} from '../../../shared/constants';
import { categoryKindId } from '../../../shared/kinds';
import { useCharacterDoc } from '../../stores/characterStore';
import { Button, Field, Input, Modal, isImeEnter } from '../../ui';
import { createCategory } from './partitionCommands';
import {
  suggestCategoryName,
  validateCategoryName,
  validateCategoryPreset,
} from './partitionLogic';
import { partitionUiActions, useCurrentKind, usePartitionUiStore } from './partitionStore';
import './partition.css';

export function CreateCategoryDialog() {
  const open = usePartitionUiStore((state) => state.createCategoryOpen);
  const selectedCategoryId = usePartitionUiStore((state) => state.selectedCategoryId);
  const doc = useCharacterDoc();
  const { kind, loading, error: kindError } = useCurrentKind();
  const presets = kind?.categoryPresets ?? [];

  const [presetId, setPresetId] = useState('');
  const [name, setName] = useState('');
  const [typeLabel, setTypeLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const initializedRef = useRef(false);
  const formId = useId();
  const listId = useId();

  const selectedPreset = presets.find((preset) => preset.id === presetId) ?? presets[0] ?? null;

  /* 打开时刷新一次品类配置，避免设置页刚改过清单还拿旧值展示/创建。 */
  useEffect(() => {
    if (open) void partitionUiActions.loadKinds(true);
  }, [open]);

  useEffect(() => {
    if (!open) {
      initializedRef.current = false;
      return;
    }
    if (initializedRef.current || !kind || presets.length === 0) return;
    initializedRef.current = true;
    const selectedCategory = doc?.categories.find((category) => category.id === selectedCategoryId);
    const preferredId = selectedCategory ? categoryKindId(selectedCategory) : '';
    const preset = presets.find((item) => item.id === preferredId) ?? presets[0];
    setPresetId(preset.id);
    setName(suggestCategoryName(preset.name, doc?.categories ?? []));
    setTypeLabel('');
    setError(null);
    setSubmitting(false);
    const timer = window.setTimeout(() => nameRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, kind, presets, doc, selectedCategoryId]);

  const choosePreset = (nextId: string): void => {
    setPresetId(nextId);
    setError(null);
    const preset = presets.find((item) => item.id === nextId);
    if (preset) setName(suggestCategoryName(preset.name, doc?.categories ?? []));
  };

  const suggestions =
    selectedPreset?.id === 'outfit'
      ? OUTFIT_TYPE_SUGGESTIONS
      : selectedPreset?.id === 'action'
        ? ACTION_TYPE_SUGGESTIONS
        : [];

  const submit = async (): Promise<void> => {
    if (submitting) return;
    if (!doc) {
      setError('收藏品尚未加载完成');
      return;
    }
    if (!kind || !selectedPreset) {
      setError(kindError ?? '品类配置尚未加载，请稍后再试');
      return;
    }
    const validation = validateCategoryName(doc.categories, name);
    if (!validation.ok) {
      setError(validation.error);
      nameRef.current?.focus();
      return;
    }
    const presetValidation = validateCategoryPreset(kind, selectedPreset.id);
    if (!presetValidation.ok) {
      setError(presetValidation.error);
      return;
    }
    setSubmitting(true);
    const result = await createCategory({
      presetId: selectedPreset.id,
      name: validation.name,
      typeLabel: typeLabel.trim() ? typeLabel.trim() : null,
    });
    setSubmitting(false);
    if (result.ok) partitionUiActions.closeCreateCategory();
    else setError(result.error ?? '创建失败');
  };

  const disabled = submitting || !kind || presets.length === 0;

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
          <Button type="submit" form={formId} variant="primary" disabled={disabled}>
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
          // 输入法组合期 Enter 是选词，不触发原生表单提交。
          if (isImeEnter(event)) event.preventDefault();
        }}
      >
        <Field
          label="类别预设（必选）"
          hint="预设来自当前品类的配置；创建后 kindId 锁死，不能改到别的预设"
          error={!loading && presets.length === 0 ? kindError ?? '品类配置尚未加载' : undefined}
        >
          {presets.length > 1 ? (
            <div className="qws-partition-segmented" role="group" aria-label="类别预设">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`qws-partition-segment${selectedPreset?.id === preset.id ? ' is-active' : ''}`}
                  aria-pressed={selectedPreset?.id === preset.id}
                  onClick={() => choosePreset(preset.id)}
                >
                  {preset.name}
                </button>
              ))}
            </div>
          ) : (
            <div className="qws-partition-static">
              {loading && !selectedPreset
                ? '正在读取品类配置…'
                : selectedPreset?.name ?? '品类配置尚未加载'}
            </div>
          )}
        </Field>

        <Field label="名称（必填）" htmlFor={`${formId}-name`} error={error ?? undefined}>
          <Input
            id={`${formId}-name`}
            ref={nameRef}
            value={name}
            invalid={Boolean(error)}
            placeholder={selectedPreset ? `例如：${selectedPreset.name}` : '例如：默认类别'}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
          />
        </Field>

        <Field label="类型标签（可空）" htmlFor={`${formId}-type`} hint="自由填写；服装套/动作条目沿旧建议值">
          <Input
            id={`${formId}-type`}
            value={typeLabel}
            list={listId}
            placeholder="可空，例如：默认 / 战斗"
            onChange={(event) => setTypeLabel(event.target.value)}
          />
          <datalist id={listId}>
            {suggestions.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
        </Field>

        <p className="qws-partition-hint">
          {selectedPreset
            ? `创建时会复制「${selectedPreset.name}」预设当时的内容（${selectedPreset.checklist.length} 项清单）；之后改预设不影响这个类别。`
            : '品类配置读取失败时不能新建类别，请稍后重试。'}
          {selectedPreset && selectedPreset.checklist.length === 0
            ? ' 该预设没有清单项，类别会以空清单创建，可以之后手动添加。'
            : ''}
          顺序追加到全局章序末尾。
        </p>
      </form>
    </Modal>
  );
}

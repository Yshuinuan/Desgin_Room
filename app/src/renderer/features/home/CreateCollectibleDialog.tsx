import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';

import type { CharacterSummary, KindConfig } from '../../../shared/types';
import { Button, Field, Input, Modal, isImeEnter } from '../../ui';
import {
  duplicateNameHint,
  EMPTY_CHARACTER_FORM,
  validateCharacterForm,
  type CharacterFormValues,
} from './homeModel';

export interface CreateCollectibleDialogProps {
  open: boolean;
  /** 全部品类（内置 + 自定义），按 `品类.json` 顺序。 */
  kinds: readonly KindConfig[];
  /** 品类接口不可用时的可读错误；非空时禁用创建。 */
  kindsError?: string | null;
  /** 打开时默认选中的品类（按当前页签 / 上次奇物品类算好）。 */
  initialKindId: string;
  /** 已有收藏品，用于重名提示（不阻止）。 */
  existing: readonly Pick<CharacterSummary, 'id' | 'name'>[];
  submitting?: boolean;
  /** 创建收藏品失败的主进程错误；保留弹窗与输入。 */
  error?: string | null;
  onOpenChange(open: boolean): void;
  onRetryKinds?(): void;
  /** 就地新建自定义品类；失败时抛出可读错误，成功后返回新品类。 */
  onCreateKind(name: string): Promise<KindConfig>;
  onCreate(values: CharacterFormValues, kindId: string): void;
}

/**
 * 建立收藏品弹窗（06 §6.3）：
 * - 顶部品类页签：全部品类 +「＋ 新建品类」，建完自动选中；
 * - 同一个表单，不分角色与奇物；品类决定新画布预置的类别/清单；
 * - 确定后直接进新画布；取消什么都不留。
 */
export function CreateCollectibleDialog({
  open,
  kinds,
  kindsError,
  initialKindId,
  existing,
  submitting = false,
  error,
  onOpenChange,
  onRetryKinds,
  onCreateKind,
  onCreate,
}: CreateCollectibleDialogProps) {
  const formId = useId();
  const nameId = useId();
  const aliasesId = useId();
  const sourceId = useId();
  const tagsId = useId();
  const summaryId = useId();
  const kindNameId = useId();

  const [kindId, setKindId] = useState(initialKindId);
  const [values, setValues] = useState<CharacterFormValues>(EMPTY_CHARACTER_FORM);
  const [touched, setTouched] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [creatingKind, setCreatingKind] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const customNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setValues(EMPTY_CHARACTER_FORM);
    setTouched(false);
    setCustomOpen(false);
    setCustomName('');
    setCustomError(null);
    const fallback = kinds.some((kind) => kind.id === initialKindId)
      ? initialKindId
      : (kinds[0]?.id ?? initialKindId);
    setKindId(fallback);
    const timer = window.setTimeout(() => nameRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
    // 只在打开时重置；打开期间 kinds 增加（新建品类）不应重置表单。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 选中的品类被外部刷新掉时回落到第一个品类。
  useEffect(() => {
    if (!open) return;
    if (kindId && kinds.some((kind) => kind.id === kindId)) return;
    setKindId(kinds[0]?.id ?? '');
  }, [kinds, kindId, open]);

  useEffect(() => {
    if (!customOpen) return;
    const timer = window.setTimeout(() => customNameRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [customOpen]);

  const errors = validateCharacterForm(values);
  const nameError = touched ? errors.name : undefined;
  const hint = duplicateNameHint(existing, values.name);
  const selectedKind = kinds.find((kind) => kind.id === kindId);
  const canSubmit = !submitting && !kindsError && Boolean(kindId) && kinds.length > 0;

  const setField = (field: keyof CharacterFormValues) => (next: string): void => {
    setValues((current) => ({ ...current, [field]: next }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setTouched(true);
    if (errors.name || !canSubmit) return;
    onCreate(values, kindId);
  };

  const handleCreateKind = async (): Promise<void> => {
    const name = customName.trim();
    if (!name) {
      setCustomError('品类名不能为空');
      return;
    }
    setCreatingKind(true);
    setCustomError(null);
    try {
      const kind = await onCreateKind(name);
      setCustomOpen(false);
      setCustomName('');
      setKindId(kind.id);
    } catch (caught) {
      setCustomError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setCreatingKind(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!submitting && !creatingKind) onOpenChange(next);
      }}
      title="建立收藏品"
      width={620}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            取消
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={!canSubmit}>
            {submitting ? '创建中…' : '创建并进入画布'}
          </Button>
        </>
      }
    >
      <div className="qws-create">
        <div className="qws-create__kindtabs" role="tablist" aria-label="品类">
          {kinds.map((kind) => (
            <button
              key={kind.id}
              type="button"
              role="tab"
              aria-selected={kind.id === kindId}
              className={`qws-kindtab${kind.id === kindId ? ' is-active' : ''}`}
              disabled={submitting || creatingKind}
              onClick={() => setKindId(kind.id)}
            >
              {kind.name}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={false}
            className="qws-kindtab qws-kindtab--add"
            disabled={submitting || creatingKind || Boolean(kindsError)}
            onClick={() => {
              setCustomOpen(true);
              setCustomError(null);
            }}
          >
            <Plus size={12} aria-hidden="true" />
            新建品类
          </button>
        </div>

        {kindsError && (
          <div className="qws-create__error" role="alert">
            <span>品类读取失败：{kindsError}</span>
            {onRetryKinds && (
              <Button size="sm" variant="ghost" onClick={onRetryKinds}>
                重试
              </Button>
            )}
          </div>
        )}

        {!kindsError && !selectedKind && (
          <div className="qws-create__error" role="alert">
            还没有可用的品类，请先在设置页新建品类。
          </div>
        )}

        {selectedKind && (
          <p className="qws-create__kindhint">
            当前品类「{selectedKind.name}」决定新画布预置的类别与清单；建好后不能再改品类。
          </p>
        )}

        {customOpen && (
          <fieldset className="qws-create__custom" disabled={creatingKind}>
            <legend>新建品类</legend>
            <Field
              label="品类名称（必填）"
              htmlFor={kindNameId}
              hint="默认一个「<名>拆解」类别（空清单）和 5 个通用词条类型，之后可在设置页修改提示词与清单。"
            >
              <Input
                id={kindNameId}
                ref={customNameRef}
                value={customName}
                placeholder="例如：生物"
                invalid={Boolean(customError)}
                onChange={(event) => {
                  setCustomName(event.target.value);
                  setCustomError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    if (isImeEnter(event)) return;
                    void handleCreateKind();
                  }
                }}
              />
            </Field>
            {customError && (
              <div className="qws-create__error" role="alert">
                {customError}
              </div>
            )}
            <div className="qws-create__custom-actions">
              <Button size="sm" variant="secondary" disabled={creatingKind} onClick={() => void handleCreateKind()}>
                {creatingKind ? '创建中…' : '创建品类'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={creatingKind}
                onClick={() => {
                  setCustomOpen(false);
                  setCustomName('');
                  setCustomError(null);
                }}
              >
                取消
              </Button>
            </div>
          </fieldset>
        )}

        <form
          id={formId}
          className="qws-charform"
          onSubmit={handleSubmit}
          onKeyDownCapture={(event) => {
            // 输入法组合期 Enter 是选词，不触发原生表单提交。
            if (isImeEnter(event)) event.preventDefault();
          }}
        >
          {error && (
            <div className="qws-charform__error" role="alert">
              {error}
            </div>
          )}

          <Field label="名字（必填）" htmlFor={nameId} error={nameError}>
            <Input
              id={nameId}
              ref={nameRef}
              value={values.name}
              invalid={Boolean(nameError)}
              placeholder="例如：大殿·白天"
              onChange={(event) => setField('name')(event.target.value)}
            />
            {hint && <span className="qws-charform__hint">{hint}</span>}
          </Field>

          <div className="qws-charform__row">
            <Field label="别名" htmlFor={aliasesId} hint="多个用逗号 / 顿号分隔，用于搜索">
              <Input
                id={aliasesId}
                value={values.aliases}
                placeholder="例如：正门大厅"
                onChange={(event) => setField('aliases')(event.target.value)}
              />
            </Field>
            <Field label="出处作品" htmlFor={sourceId} hint="留空表示原创 / 无出处">
              <Input
                id={sourceId}
                value={values.source}
                placeholder="例如：雾岛物语"
                onChange={(event) => setField('source')(event.target.value)}
              />
            </Field>
          </div>

          <div className="qws-charform__row">
            <Field label="标签" htmlFor={tagsId} hint="用于首页筛选，多个用逗号分隔">
              <Input
                id={tagsId}
                value={values.tags}
                placeholder="例如：白天、室内"
                onChange={(event) => setField('tags')(event.target.value)}
              />
            </Field>
            <Field label="一句话" htmlFor={summaryId}>
              <Input
                id={summaryId}
                value={values.summary}
                placeholder="这件东西是什么"
                onChange={(event) => setField('summary')(event.target.value)}
              />
            </Field>
          </div>
        </form>
      </div>
    </Modal>
  );
}

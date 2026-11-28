import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import type { CharacterSummary } from '../../../shared/types';
import { Button, Field, Input, Modal, Textarea, isImeEnter } from '../../ui';
import {
  duplicateNameHint,
  EMPTY_CHARACTER_FORM,
  validateCharacterForm,
  type CharacterFormValues,
} from './homeModel';

export interface CharacterFormDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  initial?: CharacterFormValues;
  submitting?: boolean;
  /** 主进程返回的错误（例如数据目录不可写）。 */
  error?: string | null;
  /** 现有收藏品，用于重名提示（不阻止，R2）。 */
  existing: readonly Pick<CharacterSummary, 'id' | 'name'>[];
  /** 编辑时排除自己。 */
  excludeId?: string;
  onOpenChange(open: boolean): void;
  onSubmit(values: CharacterFormValues): void;
}

/**
 * 编辑收藏品信息弹层（R3）：名字必填（去首尾空格）、重名只提示不阻止。
 * 新建走 `CreateCollectibleDialog`（带品类页签）；这里主要用于编辑（品类已锁定，不在此修改）。
 */
export function CharacterFormDialog({
  open,
  mode,
  initial,
  submitting = false,
  error,
  existing,
  excludeId,
  onOpenChange,
  onSubmit,
}: CharacterFormDialogProps) {
  const formId = useId();
  const nameId = useId();
  const aliasesId = useId();
  const sourceId = useId();
  const tagsId = useId();
  const summaryId = useId();
  const noteId = useId();

  const [values, setValues] = useState<CharacterFormValues>(initial ?? EMPTY_CHARACTER_FORM);
  const [touched, setTouched] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setValues(initial ?? EMPTY_CHARACTER_FORM);
    setTouched(false);
    const timer = window.setTimeout(() => nameRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, initial]);

  const errors = validateCharacterForm(values);
  const nameError = touched ? errors.name : undefined;
  const hint = duplicateNameHint(existing, values.name, mode === 'edit' ? excludeId : undefined);

  const setField = (field: keyof CharacterFormValues) => (next: string): void => {
    setValues((current) => ({ ...current, [field]: next }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setTouched(true);
    if (errors.name) return;
    onSubmit(values);
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      title={mode === 'create' ? '建立收藏品' : '编辑收藏品信息'}
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            取消
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={submitting}>
            {submitting ? '保存中…' : mode === 'create' ? '创建并进入画布' : '保存'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="qws-charform"
        onSubmit={handleSubmit}
        onKeyDownCapture={(event) => {
          // 输入法组合期 Enter 是选词，不触发原生表单提交（R3）。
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
            placeholder="例如：巫女"
            onChange={(event) => setField('name')(event.target.value)}
          />
          {hint && <span className="qws-charform__hint">{hint}</span>}
        </Field>

        <div className="qws-charform__row">
          <Field label="别名" htmlFor={aliasesId} hint="多个用逗号 / 顿号分隔，用于搜索">
            <Input
              id={aliasesId}
              value={values.aliases}
              placeholder="例如：miko、巫女小姐"
              onChange={(event) => setField('aliases')(event.target.value)}
            />
          </Field>
          <Field label="出处作品" htmlFor={sourceId} hint="留空表示原创">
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
              placeholder="例如：和风、巫女"
              onChange={(event) => setField('tags')(event.target.value)}
            />
          </Field>
          <Field label="一句话" htmlFor={summaryId}>
            <Input
              id={summaryId}
              value={values.summary}
              placeholder="这个角色是谁"
              onChange={(event) => setField('summary')(event.target.value)}
            />
          </Field>
        </div>

        <Field label="备注" htmlFor={noteId}>
          <Textarea
            id={noteId}
            value={values.note}
            rows={4}
            placeholder="长期备注，可留空"
            onChange={(event) => setField('note')(event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

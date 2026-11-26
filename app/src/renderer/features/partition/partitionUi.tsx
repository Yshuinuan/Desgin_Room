/** 划分模块内部复用的轻量 UI（不新增全局基元、不引 UI 框架）。 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { CONTAINER_COLORS } from '../../../shared/constants';
import { registerDraftFlush } from '../../stores/pendingDrafts';
import { Input, Textarea, isImeEnter } from '../../ui';

/** 文本输入停止后自动提交的等待时间：兼顾「即时保存」与撤销粒度。 */
const AUTO_COMMIT_MS = 800;

export type CommitResult = { ok: boolean; error?: string } | boolean | void;

function resultError(result: CommitResult): string | null {
  if (result === false) return '保存失败，请重试';
  if (result && typeof result === 'object' && !result.ok) return result.error ?? '保存失败';
  return null;
}

export interface CommitInputProps {
  value: string;
  onCommit(next: string): CommitResult;
  validate?(next: string): string | null;
  normalize?(raw: string): string;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  list?: string;
}

/**
 * 失焦 / Enter 提交的文本输入：文字输入期间不写文档，避免一个字一条撤销记录；
 * 校验失败时保留输入并给行内提示，不产生半截写入。
 */
export function CommitInput({
  value,
  onCommit,
  validate,
  normalize = (raw) => raw,
  placeholder,
  ariaLabel,
  disabled = false,
  id,
  className,
  list,
}: CommitInputProps) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const lastValueRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  const validateRef = useRef(validate);
  const normalizeRef = useRef(normalize);
  const mountedRef = useRef(true);
  const flushRef = useRef<() => void>(() => undefined);
  onCommitRef.current = onCommit;
  validateRef.current = validate;
  normalizeRef.current = normalize;

  /* 未提交草稿的同步提交入口（关窗 / 切模式 / 切角色 / 离开路由时由 forceSave 调用）。 */
  flushRef.current = () => {
    if (disabled) return;
    const next = normalizeRef.current(draft);
    if (next === normalizeRef.current(value)) return;
    if (validateRef.current?.(next)) return;
    const failure = resultError(onCommitRef.current(next));
    if (failure) {
      if (mountedRef.current) setError(failure);
      return;
    }
    lastValueRef.current = next;
    if (mountedRef.current) {
      setDraft(next);
      setError(null);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    const unregister = registerDraftFlush(() => flushRef.current());
    return () => {
      flushRef.current();
      mountedRef.current = false;
      unregister();
    };
  }, []);

  useEffect(() => {
    if (lastValueRef.current === value) return;
    lastValueRef.current = value;
    setDraft(value);
    setError(null);
  }, [value]);

  /* 停止输入 800ms 后自动保存一次（失焦 / Enter 仍会立即提交）。 */
  useEffect(() => {
    if (disabled) return;
    const next = normalizeRef.current(draft);
    if (next === normalizeRef.current(value)) return;
    if (validateRef.current?.(next)) return;
    const timer = window.setTimeout(() => {
      const failure = resultError(onCommitRef.current(next));
      if (failure) {
        setError(failure);
        return;
      }
      lastValueRef.current = next;
      setError(null);
    }, AUTO_COMMIT_MS);
    return () => window.clearTimeout(timer);
  }, [draft, value, disabled]);

  const commit = (): void => {
    const next = normalize(draft);
    if (next === normalize(value)) {
      setDraft(next);
      setError(null);
      return;
    }
    const validationError = validate?.(next) ?? null;
    if (validationError) {
      setError(validationError);
      return;
    }
    const failure = resultError(onCommit(next));
    if (failure) {
      setError(failure);
      return;
    }
    lastValueRef.current = next;
    setDraft(next);
    setError(null);
  };

  return (
    <div className={`qws-partition-commit${className ? ` ${className}` : ''}`}>
      <Input
        id={id}
        className="qws-partition-commit__input"
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        list={list}
        aria-invalid={error ? true : undefined}
        invalid={Boolean(error)}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (isImeEnter(event)) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(value);
            setError(null);
            event.currentTarget.blur();
          }
        }}
      />
      {error && <span className="qws-partition-commit__error">{error}</span>}
    </div>
  );
}

export interface CommitTextareaProps {
  value: string;
  onCommit(next: string): CommitResult;
  placeholder?: string;
  ariaLabel?: string;
  rows?: number;
}

/** 长文本：失焦保存；Esc 还原。 */
export function CommitTextarea({ value, onCommit, placeholder, ariaLabel, rows = 3 }: CommitTextareaProps) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const lastValueRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  const mountedRef = useRef(true);
  const flushRef = useRef<() => void>(() => undefined);
  onCommitRef.current = onCommit;

  /* 未提交草稿的同步提交入口（由 characterActions.forceSave 统一触发）。 */
  flushRef.current = () => {
    if (draft === value) return;
    const failure = resultError(onCommitRef.current(draft));
    if (failure) {
      if (mountedRef.current) setError(failure);
      return;
    }
    lastValueRef.current = draft;
    if (mountedRef.current) setError(null);
  };

  useEffect(() => {
    mountedRef.current = true;
    const unregister = registerDraftFlush(() => flushRef.current());
    return () => {
      flushRef.current();
      mountedRef.current = false;
      unregister();
    };
  }, []);

  useEffect(() => {
    if (lastValueRef.current === value) return;
    lastValueRef.current = value;
    setDraft(value);
    setError(null);
  }, [value]);

  useEffect(() => {
    if (draft === value) return;
    const timer = window.setTimeout(() => {
      const failure = resultError(onCommitRef.current(draft));
      if (failure) {
        setError(failure);
        return;
      }
      lastValueRef.current = draft;
      setError(null);
    }, AUTO_COMMIT_MS);
    return () => window.clearTimeout(timer);
  }, [draft, value]);

  const commit = (): void => {
    if (draft === value) {
      setError(null);
      return;
    }
    const failure = resultError(onCommit(draft));
    if (failure) {
      setError(failure);
      return;
    }
    lastValueRef.current = draft;
    setError(null);
  };

  return (
    <div className="qws-partition-commit">
      <Textarea
        className="qws-partition-commit__textarea"
        value={draft}
        rows={rows}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(value);
            setError(null);
            event.currentTarget.blur();
          }
        }}
      />
      {error && <span className="qws-partition-commit__error">{error}</span>}
    </div>
  );
}

export function Section({
  title,
  extra,
  children,
  className,
}: {
  title: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`qws-partition-section${className ? ` ${className}` : ''}`}>
      <div className="qws-partition-section__head">
        <span className="qws-partition-section__title">{title}</span>
        {extra !== undefined && <span className="qws-partition-section__extra">{extra}</span>}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="qws-partition-row">
      <span className="qws-partition-row__label">{label}</span>
      <span className="qws-partition-row__value">{children}</span>
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="qws-partition-hint">{children}</p>;
}

export function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="qws-partition-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className="qws-partition-progress__fill" style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
    </div>
  );
}

export function ColorPalette({
  value,
  onChange,
}: {
  value: number;
  onChange(index: number): void;
}) {
  return (
    <div className="qws-partition-colors" role="group" aria-label="容器颜色">
      {CONTAINER_COLORS.map((color, index) => (
        <button
          key={color}
          type="button"
          className={`qws-partition-color${index === value ? ' is-active' : ''}`}
          style={{ background: color }}
          aria-label={`颜色 ${index + 1}`}
          aria-pressed={index === value}
          onClick={() => onChange(index)}
        />
      ))}
    </div>
  );
}

export function splitCommaList(raw: string): string[] {
  return raw
    .split(/[,，、;；\n\r]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function joinCommaList(items: readonly string[]): string {
  return items.join('、');
}

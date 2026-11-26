import type { ReactNode } from 'react';

import { cx } from './utils';

export interface CheckboxProps {
  checked: boolean;
  onChange(checked: boolean): void;
  label?: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
  id,
  className,
}: CheckboxProps) {
  return (
    <label className={cx('qws-checkbox', className)}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="qws-checkbox__box" aria-hidden="true" />
      {label !== undefined && <span className="qws-checkbox__label">{label}</span>}
    </label>
  );
}

import type { ReactNode } from 'react';

import { cx } from './utils';

export interface FieldProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  className?: string;
  children?: ReactNode;
}

export function Field({ label, hint, error, htmlFor, className, children }: FieldProps) {
  return (
    <div className={cx('qws-field', className)}>
      {label !== undefined && (
        <label className="qws-field__label" htmlFor={htmlFor}>
          {label}
        </label>
      )}
      {children}
      {error ? (
        <span className="qws-field__error">{error}</span>
      ) : (
        hint !== undefined && <span className="qws-field__hint">{hint}</span>
      )}
    </div>
  );
}

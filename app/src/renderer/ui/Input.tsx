import { forwardRef, type InputHTMLAttributes } from 'react';

import { cx } from './utils';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid = false, className, ...rest },
  ref,
) {
  return (
    <input
      {...rest}
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cx('qws-input', invalid && 'qws-input--invalid', className)}
    />
  );
});

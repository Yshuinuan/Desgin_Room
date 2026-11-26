import { forwardRef, type SelectHTMLAttributes } from 'react';

import { cx } from './utils';

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <select {...rest} ref={ref} className={cx('qws-select', className)}>
      {children}
    </select>
  );
});

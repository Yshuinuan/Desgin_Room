import { forwardRef, type ButtonHTMLAttributes } from 'react';

import { cx } from './utils';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 必填：图标按钮没有可见文字，必须给读屏一个名字。 */
  label: string;
  size?: 'sm' | 'md';
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = 'md', className, type = 'button', title, ...rest },
  ref,
) {
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-label={label}
      title={title ?? label}
      className={cx('qws-icon-btn', size === 'sm' && 'qws-icon-btn--sm', className)}
    />
  );
});

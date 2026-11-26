import { forwardRef, type TextareaHTMLAttributes } from 'react';

import { cx } from './utils';

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, ...rest },
  ref,
) {
  return <textarea {...rest} ref={ref} className={cx('qws-textarea', className)} />;
});

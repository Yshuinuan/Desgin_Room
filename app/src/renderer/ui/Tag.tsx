import type { ReactNode } from 'react';

import { cx } from './utils';

export type TagTone = 'neutral' | 'accent' | 'warning' | 'danger';

export interface TagProps {
  tone?: TagTone;
  children: ReactNode;
  title?: string;
}

export function Tag({ tone = 'neutral', children, title }: TagProps) {
  return (
    <span className={cx('qws-tag', tone !== 'neutral' && `qws-tag--${tone}`)} title={title}>
      {children}
    </span>
  );
}

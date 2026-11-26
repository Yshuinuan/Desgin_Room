import type { ReactNode } from 'react';

export interface TooltipProps {
  /** 悬浮提示文案；原生 title 兜底，不引第三方 tooltip 库。 */
  label: string;
  children: ReactNode;
}

export function Tooltip({ label, children }: TooltipProps) {
  return (
    <span className="qws-tooltip" title={label}>
      {children}
    </span>
  );
}

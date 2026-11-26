import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="qws-empty">
      <div className="qws-empty__title">{title}</div>
      {description !== undefined && <div className="qws-empty__description">{description}</div>}
      {action !== undefined && <div className="qws-empty__action">{action}</div>}
    </div>
  );
}

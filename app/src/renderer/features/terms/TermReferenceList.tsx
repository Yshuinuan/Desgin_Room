/** 词条引用位置列表（R6 / R10）：角色 > 类别 > 容器，点击跳工作台并带 ?focus=<元素id>。 */

import { ChevronRight, LocateFixed } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import type { TermReferenceLocation } from '../../../shared/types';
import { buildReferencePath, referenceBreadcrumb } from './termLogic';

export interface TermReferenceListProps {
  count: number;
  references: TermReferenceLocation[];
  /** 画布右检查器里的紧凑版：只列前几条。 */
  compact?: boolean;
  limit?: number;
  emptyText?: string;
}

export function TermReferenceList({
  count,
  references,
  compact = false,
  limit,
  emptyText,
}: TermReferenceListProps) {
  const navigate = useNavigate();
  const visible = limit && limit > 0 ? references.slice(0, limit) : references;
  const hidden = references.length - visible.length;

  return (
    <div className={`qws-term-refs${compact ? ' qws-term-refs--compact' : ''}`}>
      <div className="qws-term-refs__summary">
        引用 <strong>{count}</strong> 次
        {references.length > 0 && ` · ${references.length} 处位置`}
      </div>

      {visible.length === 0 ? (
        <p className="qws-term-refs__empty">{emptyText ?? '还没有任何画布引用'}</p>
      ) : (
        <ul className="qws-term-refs__list">
          {visible.map((reference) => {
            const breadcrumb = referenceBreadcrumb(reference);
            return (
              <li key={`${reference.elementId}-${reference.containerId ?? 'unarchived'}`}>
                <button
                  type="button"
                  className="qws-term-refs__row"
                  title={`${reference.characterName} > ${breadcrumb.category} > ${breadcrumb.container}（在工作台定位）`}
                  onClick={() => navigate(buildReferencePath(reference))}
                >
                  <LocateFixed size={12} aria-hidden="true" className="qws-term-refs__icon" />
                  <span className="qws-term-refs__character">{reference.characterName}</span>
                  <ChevronRight size={11} aria-hidden="true" />
                  {reference.containerId ? (
                    <>
                      <span>{breadcrumb.category}</span>
                      <ChevronRight size={11} aria-hidden="true" />
                      <span>{breadcrumb.container}</span>
                    </>
                  ) : (
                    <span className="qws-term-refs__unarchived">未归档</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {hidden > 0 && (
        <p className="qws-term-refs__more">还有 {hidden} 处位置，请到词条库查看完整列表。</p>
      )}
    </div>
  );
}

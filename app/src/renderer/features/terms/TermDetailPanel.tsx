/**
 * 画布右检查器里的词条详情（R10，签名由任务书固定）：
 * 只读展示名称 / 类型 / 一句话 / 要点 / 参考图缩略图 / 引用数与位置摘要，
 * 提供「在词条库中编辑」按钮。termId 为空或词条不存在时给占位，不崩。
 */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, X } from 'lucide-react';

import type { TermReferencesResult } from '../../../shared/ipc';
import { termActions, useTerms, useTermStatus, useTermStore } from '../../stores';
import { Button, IconButton, Tag } from '../../ui';
import { TermImages } from './TermImages';
import { TermReferenceList } from './TermReferenceList';
import { useTermKindCatalog } from './useTermKindCatalog';
import { useWindowFocus } from './useTermHooks';
import { buildTermLibraryPath, resolveTermKind } from './termLogic';
import './terms.css';

export interface TermDetailPanelProps {
  termId: string | null;
  onClose?: () => void;
}

interface ReferenceView {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data: TermReferencesResult | null;
  error: string | null;
  incomplete: boolean;
}

const IDLE_REFERENCES: ReferenceView = {
  status: 'idle',
  data: null,
  error: null,
  incomplete: false,
};

export function TermDetailPanel({ termId, onClose }: TermDetailPanelProps) {
  const navigate = useNavigate();
  const terms = useTerms();
  const termStatus = useTermStatus();
  const termStoreError = useTermStore((state) => state.error);
  const kindData = useTermKindCatalog();
  const term = termId ? terms.find((item) => item.id === termId) : undefined;
  const [references, setReferences] = useState<ReferenceView>(IDLE_REFERENCES);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (termStatus === 'idle') void termActions.load();
  }, [termStatus]);

  // 窗口重新聚焦时刷新引用位置（不在每次渲染做）。
  useWindowFocus(() => {
    if (termId) setRefreshKey((value) => value + 1);
  });

  useEffect(() => {
    if (!termId || !term) {
      setReferences(IDLE_REFERENCES);
      return;
    }
    let disposed = false;
    setReferences({ status: 'loading', data: null, error: null, incomplete: false });
    void termActions.references(termId).then((result) => {
      if (disposed) return;
      if (result.ok) {
        setReferences({ status: 'ready', data: result.data, error: null, incomplete: false });
        return;
      }
      setReferences({
        status: 'error',
        data: null,
        error: result.error.message,
        incomplete: result.error.code === 'VALIDATION_ERROR',
      });
    });
    return () => {
      disposed = true;
    };
  }, [termId, term, refreshKey]);

  const header = (
    <div className="qws-term-panel__header">
      <span className="qws-term-panel__eyebrow">词条</span>
      {onClose && (
        <IconButton size="sm" label="关闭词条详情" onClick={onClose}>
          <X size={14} />
        </IconButton>
      )}
    </div>
  );

  if (!termId) {
    return (
      <div className="qws-term-panel">
        {header}
        <div className="qws-term-panel__empty">未选中词条</div>
        <p className="qws-term-panel__hint">双击画布上的词条卡可查看详情。</p>
      </div>
    );
  }

  if (!term) {
    return (
      <div className="qws-term-panel">
        {header}
        <div className="qws-term-panel__empty">
          {termStatus === 'loading' || termStatus === 'idle'
            ? '正在加载词条…'
            : termStatus === 'error'
              ? '词条读取失败'
              : '词条不存在或已删除'}
        </div>
        {termStatus === 'error' && termStoreError && (
          <p className="qws-term-panel__muted">{termStoreError}</p>
        )}
        {termStatus === 'error' && (
          <Button size="sm" onClick={() => void termActions.load()}>
            重试加载词条
          </Button>
        )}
        {onClose && (
          <Button size="sm" variant="ghost" onClick={onClose}>
            关闭
          </Button>
        )}
      </div>
    );
  }

  const referenceCount = references.data?.count ?? term.referenceCount;
  const kindOption = resolveTermKind(kindData.catalog, term.kind);

  return (
    <div className="qws-term-panel">
      {header}

      <div className="qws-term-panel__title-row">
        <h2 className="qws-term-panel__name">{term.name}</h2>
        <Tag title={`${kindOption.groupName} · ${kindOption.label}`}>{kindOption.label}</Tag>
      </div>

      {term.aliases.length > 0 && (
        <div className="qws-term-panel__aliases">
          别名：{term.aliases.join('，')}
        </div>
      )}

      <section className="qws-term-panel__section">
        <div className="qws-term-panel__label">一句话</div>
        {term.summary.trim() ? (
          <p className="qws-term-panel__text">{term.summary}</p>
        ) : (
          <p className="qws-term-panel__muted">还没写一句话</p>
        )}
      </section>

      <section className="qws-term-panel__section">
        <div className="qws-term-panel__label">要点</div>
        {term.points.length > 0 ? (
          <ul className="qws-term-panel__points">
            {term.points.map((point, index) => (
              <li key={`${index}-${point}`}>{point}</li>
            ))}
          </ul>
        ) : (
          <p className="qws-term-panel__muted">还没有要点</p>
        )}
      </section>

      <section className="qws-term-panel__section">
        <TermImages images={term.images} readOnly compact onChange={() => undefined} />
      </section>

      <section className="qws-term-panel__section qws-term-panel__section--refs">
        <div className="qws-term-panel__label">被谁用过</div>
        {references.status === 'ready' && references.data ? (
          <TermReferenceList
            count={references.data.count}
            references={references.data.references}
            compact
            limit={3}
            emptyText="还没有任何画布引用"
          />
        ) : (
          <>
            <div className="qws-term-refs__summary">
              引用 <strong>{referenceCount}</strong> 次
            </div>
            <p className="qws-term-panel__muted">
              {references.status === 'loading'
                ? '正在统计引用位置…'
                : references.status === 'error'
                  ? references.incomplete
                    ? '引用统计不完整：有角色文档无法读取；数字可能偏低。'
                    : `引用统计暂不可用：${references.error ?? '未知错误'}`
                  : '引用位置加载后显示'}
            </p>
          </>
        )}
      </section>

      <div className="qws-term-panel__actions">
        <Button
          variant="primary"
          size="sm"
          block
          onClick={() => {
            navigate(buildTermLibraryPath(term.id));
          }}
        >
          <BookOpen size={14} aria-hidden="true" />
          在词条库中编辑
        </Button>
      </div>
    </div>
  );
}

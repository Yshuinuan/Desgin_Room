/**
 * 报告页（任务书 R1–R12）：读当前角色文档 + 词条库现算报告，不存第二份数据。
 * 只负责加载 / 错误态 / 空态 / 错误边界；预览、排序、导出、复制在 ReportView。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { DATA_VERSION } from '../../../shared/constants';
import type { KindConfig } from '../../../shared/types';
import {
  characterActions,
  getQws,
  termActions,
  useCharacterDoc,
  useCharacterLoadError,
  useCharacterMeta,
  useCharacterStatus,
  useTerms,
  useTermStatus,
  useTermStore,
} from '../../stores';
import { Button } from '../../ui';
import { ReportErrorBoundary } from './ReportErrorBoundary';
import { ReportView } from './ReportView';
import { buildReport } from './reportModel';
import './report.css';

export function ReportPage() {
  const navigate = useNavigate();
  const { characterId } = useParams<{ characterId: string }>();

  const goBack = useCallback((): void => {
    navigate(characterId ? `/character/${characterId}/workspace` : '/');
  }, [navigate, characterId]);

  return (
    <ReportErrorBoundary onBack={goBack}>
      <ReportPageContent />
    </ReportErrorBoundary>
  );
}

function ReportPageContent() {
  const { characterId } = useParams<{ characterId: string }>();
  const navigate = useNavigate();
  const status = useCharacterStatus();
  const doc = useCharacterDoc();
  const meta = useCharacterMeta();
  const terms = useTerms();
  const termStatus = useTermStatus();
  const termError = useTermStore((state) => state.error);
  const { message: loadError, path: loadErrorPath } = useCharacterLoadError();

  const [markAiInReport, setMarkAiInReport] = useState(true);
  const [dataVersion, setDataVersion] = useState<number>(DATA_VERSION);
  const [kindConfig, setKindConfig] = useState<KindConfig | null>(null);
  const kindId = meta?.kindId?.trim() || 'character';

  useEffect(() => {
    if (!characterId) return;
    void characterActions.open(characterId);
  }, [characterId]);

  // 品类显示名从品类配置读（06 §6.6）；失败/旧 preload 时 buildReport 会回退内置名。
  useEffect(() => {
    let cancelled = false;
    setKindConfig(null);
    void (async () => {
      try {
        const api = getQws().kinds;
        if (!api) return;
        const result = await api.list();
        if (cancelled || !result.ok) return;
        setKindConfig(result.data.find((kind) => kind.id === kindId) ?? null);
      } catch {
        // 读品类失败不影响报告，保留内置/kindId 回退。
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kindId]);

  // 离开报告页时强制落盘：拖拽排序后立刻刷新 / 关页面也不丢（AC9）。
  useEffect(
    () => () => {
      void characterActions.forceSave();
    },
    [],
  );

  useEffect(() => {
    if (termStatus !== 'idle') return;
    void termActions.load();
  }, [termStatus]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await getQws().settings.get();
        if (!cancelled && result.ok) {
          setDataVersion(result.data.dataVersion);
          setMarkAiInReport(result.data.ai.markAiInReport);
        }
      } catch {
        // 读取失败用默认 DATA_VERSION，不影响报告。
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 数据不变就不重复算（R12）；数据 / 词条 / 品类配置变化会自动重算并刷新生成时间。
  const computed = useMemo(() => {
    if (!meta || !doc) return null;
    return {
      report: buildReport({ meta, doc, terms, markAiInReport, kind: kindConfig }),
      generatedAt: new Date(),
    };
  }, [meta, doc, terms, markAiInReport, kindConfig]);

  if (!characterId) {
    return (
      <div className="qws-report qws-report--state">
        <div className="qws-error-panel" role="alert">
          <div className="qws-error-panel__title">没有找到收藏品</div>
          <div className="qws-error-panel__message">报告地址缺少收藏品 id。</div>
          <div className="qws-error-panel__actions">
            <Button variant="primary" onClick={() => navigate('/')}>
              返回首页
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="qws-report qws-report--state">
        <div className="qws-loading">正在加载收藏品…</div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="qws-report qws-report--state">
        <div className="qws-error-panel" role="alert">
          <div className="qws-error-panel__title">收藏品读取失败</div>
          <div className="qws-error-panel__message">{loadError ?? '未知错误'}</div>
          {loadErrorPath && <div className="qws-error-panel__path">{loadErrorPath}</div>}
          <div className="qws-error-panel__actions">
            <Button variant="primary" onClick={() => navigate('/')}>
              返回首页
            </Button>
            <Button variant="ghost" onClick={() => void characterActions.open(characterId)}>
              重试
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!computed || !meta) {
    return (
      <div className="qws-report qws-report--state">
        <div className="qws-loading">正在计算报告…</div>
      </div>
    );
  }

  return (
    <ReportView
      characterId={characterId}
      meta={meta}
      report={computed.report}
      generatedAt={computed.generatedAt}
      dataVersion={dataVersion}
      termError={termStatus === 'error' ? (termError ?? '未知错误') : null}
      onRetryTerms={() => void termActions.load()}
    />
  );
}

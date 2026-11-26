/** 报告页错误边界（任务书 R11）：报告计算 / 渲染异常时给可读错误与返回按钮，不白屏。 */

import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from '../../ui';

export interface ReportErrorBoundaryProps {
  children: ReactNode;
  /** 返回工作台；不传时只提供「重试渲染」。 */
  onBack?: () => void;
}

interface ReportErrorBoundaryState {
  error: Error | null;
}

export class ReportErrorBoundary extends Component<
  ReportErrorBoundaryProps,
  ReportErrorBoundaryState
> {
  override state: ReportErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ReportErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[报告] 渲染出错', error, info.componentStack);
  }

  private reset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="qws-report-error" role="alert">
        <div className="qws-report-error__panel">
          <div className="qws-report-error__title">报告显示出了问题</div>
          <div className="qws-report-error__message">{this.state.error.message}</div>
          <div className="qws-report-error__hint">
            数据没有丢失；可以重试渲染，或先返回工作台再重新进入这个角色。
          </div>
          <div className="qws-report-error__actions">
            <Button variant="primary" onClick={this.reset}>
              重试渲染
            </Button>
            {this.props.onBack && (
              <Button variant="secondary" onClick={this.props.onBack}>
                返回工作台
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

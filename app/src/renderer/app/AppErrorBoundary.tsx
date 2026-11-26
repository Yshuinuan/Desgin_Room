/** 应用级错误边界（R7）：任一页面渲染崩溃时给可读错误页，不白屏。 */

import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from '../ui';

export interface AppErrorBoundaryProps {
  children: ReactNode;
  /** 返回首页；由 App 内的路由包装传入。 */
  onGoHome?: () => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[qws] 页面渲染出错', error, info.componentStack);
  }

  private retry = (): void => {
    this.setState({ error: null });
  };

  private goHome = (): void => {
    this.setState({ error: null });
    this.props.onGoHome?.();
  };

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="qws-app-error" role="alert">
        <div className="qws-app-error__panel">
          <div className="qws-app-error__title">界面显示出了问题</div>
          <div className="qws-app-error__message">{this.state.error.message}</div>
          <div className="qws-app-error__hint">
            数据没有丢失：自动保存仍然有效。可以先重试渲染；如果还不行，返回首页重新进入。
          </div>
          <div className="qws-app-error__actions">
            <Button variant="primary" onClick={this.retry}>
              重试渲染
            </Button>
            {this.props.onGoHome && (
              <Button variant="secondary" onClick={this.goHome}>
                返回首页
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

/** 画布错误边界（R13）：至少显示可读错误，不让一层抛错导致白屏。 */

import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface CanvasErrorBoundaryProps {
  children: ReactNode;
  /** 出错时显示的模块名，如「画布元素层」。 */
  label?: string;
}

interface CanvasErrorBoundaryState {
  error: Error | null;
}

export class CanvasErrorBoundary extends Component<
  CanvasErrorBoundaryProps,
  CanvasErrorBoundaryState
> {
  override state: CanvasErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): CanvasErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[画布] ${this.props.label ?? '画布层'}渲染出错`, error, info.componentStack);
  }

  private reset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="qws-canvas-error" role="alert">
        <div className="qws-canvas-error__title">
          {this.props.label ?? '画布'}显示出了问题
        </div>
        <div className="qws-canvas-error__message">{this.state.error.message}</div>
        <div className="qws-canvas-error__hint">
          数据没有丢失；可以重试渲染，或先返回首页再重新进入这个角色。
        </div>
        <button type="button" className="qws-canvas-error__retry" onClick={this.reset}>
          重试渲染
        </button>
      </div>
    );
  }
}

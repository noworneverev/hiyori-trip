import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';

interface ChunkErrorBoundaryProps {
  children: ReactNode;
  isZh?: boolean;
  onDismiss?: () => void;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
}

/**
 * Lightweight boundary around lazy-loaded tabs and modals so an offline or stale
 * dynamic chunk failure degrades gracefully instead of unmounting the whole app.
 */
export class ChunkErrorBoundary extends Component<ChunkErrorBoundaryProps, ChunkErrorBoundaryState> {
  public state: ChunkErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ChunkErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.warn('[ChunkErrorBoundary] Lazy chunk error:', error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  public render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isZh = this.props.isZh !== false;
    return (
      <div className="my-8 mx-auto max-w-sm rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#161618] p-6 text-center space-y-3">
        <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center mx-auto">
          <WifiOff className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {isZh ? '模組載入失敗' : 'Unable to load module'}
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            {isZh
              ? '目前可能處於離線狀態或已有新版本部署，請重試或重新整理頁面。'
              : 'You may be offline or a newer version was deployed. Retry or reload the page.'}
          </p>
        </div>
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isZh ? '重試' : 'Retry'}</span>
          </button>
          {this.props.onDismiss && (
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onDismiss?.();
              }}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 text-xs font-medium cursor-pointer"
            >
              {isZh ? '關閉' : 'Close'}
            </button>
          )}
        </div>
      </div>
    );
  }
}

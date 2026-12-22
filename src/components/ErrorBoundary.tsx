import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('SelahCue ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let displayText = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          displayText = `${parsed.operationType?.toUpperCase() ?? 'DATA'} error: ${parsed.error}`;
        }
      } catch {
        // Use plain message
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F6F8] dark:bg-[#0B0B0D] text-[#111114] dark:text-[#F4F4F6] p-6">
          <div className="max-w-lg w-full rounded-2xl border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#151518] p-6 space-y-4 shadow-lg">
            <h1 className="text-lg font-semibold">Something needs attention</h1>
            <p className="text-sm text-[#6B6B76] dark:text-[#8E8E98] break-words">{displayText}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              Return to Studio
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

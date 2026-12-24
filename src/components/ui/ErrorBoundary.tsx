import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';

interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Đã xảy ra lỗi không mong muốn.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('GV Star ErrorBoundary:', error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-md border border-line bg-surface-raised p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-ink">
                {this.props.title || 'Đã xảy ra sự cố hiển thị'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                {this.state.errorMessage}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="primary" onClick={this.handleReset}>
                  <RotateCcw className="h-4 w-4" />
                  Thử lại
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    window.location.href = '/';
                  }}
                >
                  Về trang chủ
                </Button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

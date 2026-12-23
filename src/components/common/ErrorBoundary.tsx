import { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary" style={{ padding: "20px", textAlign: "center" }}>
          <h2>Something went wrong</h2>
          <p className="muted">An unexpected error occurred. Please try refreshing the page or reopening the repository.</p>
          {this.state.error && (
            <details style={{ marginTop: "16px", textAlign: "left" }}>
              <summary>Error details</summary>
              <pre style={{ background: "var(--bg-elevated)", padding: "12px", overflow: "auto" }}>
                {this.state.error.toString()}
              </pre>
            </details>
          )}
          <button
            className="primary"
            style={{ marginTop: "16px" }}
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

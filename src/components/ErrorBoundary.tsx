import React from "react";
import { ArrowClockwise, WarningCircle } from "@phosphor-icons/react";

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("ViewportLab UI crashed:", error, info);
  }

  private handleRecover = () => {
    this.setState({ error: null });
  };

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="error-boundary-screen" role="alert">
          <div className="error-boundary-card">
            <WarningCircle size={28} weight="bold" className="danger-icon" />
            <h1 className="error-boundary-title">ViewportLab UI Error</h1>
            <p className="error-boundary-message">
              {this.state.error.message || "An unexpected rendering error occurred."}
            </p>
            <button
              type="button"
              className="btn-primary error-boundary-btn"
              onClick={this.handleRecover}
            >
              <ArrowClockwise size={14} weight="bold" />
              <span>Recover Studio</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

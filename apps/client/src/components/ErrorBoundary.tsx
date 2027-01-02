import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportClientError } from "../services/api";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void reportClientError(
      "",
      __APP_VERSION__,
      error.message || "React render error",
      info.componentStack?.slice(0, 450) ?? "ErrorBoundary",
    );
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="login-page" role="alert">
          <div className="login-card" style={{ textAlign: "center" }}>
            <h1 className="login-title" style={{ marginBlockEnd: 8 }}>
              حدث خطأ غير متوقع في الواجهة
            </h1>
            <p className="modal-body" style={{ marginBlockEnd: 16 }}>
              بياناتك المسجّلة في الخادم والمسودة المحلية آمنة. اضغط الزر أدناه لإعادة تحميل الشاشة.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => window.location.reload()}
            >
              إعادة تحميل الواجهة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

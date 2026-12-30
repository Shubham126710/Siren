import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Prevents silent blank #000000 windows if a runtime or HMR error occurs.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is displayed inline inside the recovery panel below.
  }

  render() {
    if (this.state.error) {
      return (
        <div className="h-full w-full bg-black text-[#f4f4f5] flex items-center justify-center p-8">
          <div className="w-full max-w-[460px] border border-[#1c1c1f] p-6 space-y-4">
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#a1a1aa]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#dc2626]" />
              <span>Render Error</span>
            </div>
            <p className="font-mono text-[12px] text-[#f4f4f5] break-words">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-8 px-4 bg-[#f4f4f5] text-black font-mono text-[10.5px] uppercase tracking-[0.08em] cursor-pointer"
            >
              Reload Window
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

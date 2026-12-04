import * as React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./styles.css";

class SidePanelErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen p-4 bg-[#0e0f12] text-[#f3f4f6] space-y-3 text-xs">
          <div className="font-semibold text-sm text-orange-400">Open Prompt OS</div>
          <div className="rounded-lg p-3 bg-red-500/10 border border-red-500/30 text-red-200">
            Something went wrong: {this.state.error.message}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-3 py-1.5 rounded-lg bg-orange-500 text-white font-semibold cursor-pointer"
          >
            Reload Side Panel
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <SidePanelErrorBoundary>
        <App />
      </SidePanelErrorBoundary>
    </React.StrictMode>,
  );
}

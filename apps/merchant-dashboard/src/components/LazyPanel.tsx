"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { Alert, Button, Card, Spinner } from "@wpay/ui";

class PanelErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Failed to load dashboard section", error, info);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <Card title="Section unavailable">
          <Alert tone="error">
            This section could not be loaded. {this.state.error.message}
          </Alert>
          <div className="wp-row" style={{ marginTop: 12 }}>
            <Button onClick={() => window.location.reload()}>Reload page</Button>
          </div>
        </Card>
      );
    }
    return this.props.children;
  }
}

export function PanelLoading({ label }: { label: string }): React.ReactElement {
  return (
    <Card title={`Loading ${label.toLowerCase()}…`}>
      <div className="wp-row" role="status">
        <Spinner />
        <span className="wp-muted">Loading {label.toLowerCase()}…</span>
      </div>
    </Card>
  );
}

/** Keeps a lazily loaded panel mounted (hidden) after its first activation. */
export function LazyPanel({
  active = true,
  children,
}: {
  active?: boolean;
  children: ReactNode;
}): React.ReactElement {
  return (
    <div hidden={!active}>
      <PanelErrorBoundary>{children}</PanelErrorBoundary>
    </div>
  );
}

"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

/** QR rendering is optional; a failed lazy chunk must not break checkout. */
export default class QrBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Failed to load the checkout QR code", error, info);
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="checkout-qr">
          <p className="wp-muted" role="status">
            QR code unavailable. Copy the invoice number or open this page on your phone instead.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

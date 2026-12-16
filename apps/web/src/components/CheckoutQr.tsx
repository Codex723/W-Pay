"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";

/**
 * Shares the current invoice URL with a phone. The value is computed after
 * mount so the server-rendered checkout never encodes a stale or empty URL.
 */
export default function CheckoutQr({ number }: { number: string }): React.ReactElement | null {
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    setHref(`${window.location.origin}/?invoice=${encodeURIComponent(number)}`);
  }, [number]);
  if (!href) return null;
  return (
    <div className="checkout-qr">
      <QRCodeSVG
        value={href}
        size={132}
        level="M"
        marginSize={2}
        title="QR code for this invoice checkout URL"
      />
      <p className="wp-muted">Scan to open invoice {number} on a phone.</p>
    </div>
  );
}

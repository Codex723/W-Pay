"use client";

import type { AssetRecord } from "@wpay/types";
import { shortAddress } from "../lib/checkout";

/** Asset code, issuer and network — never a ticker inferred from a contract id. */
export default function AssetSummary({ asset }: { asset: AssetRecord }): React.ReactElement {
  if (!asset.code) {
    return (
      <span>
        Unverified asset · {shortAddress(asset.token)} · {asset.network}
      </span>
    );
  }
  return (
    <span>
      {asset.code}
      {asset.issuer ? ` · issuer ${shortAddress(asset.issuer)}` : " · native"} · {asset.network}
      {asset.verified ? "" : " · unverified"}
    </span>
  );
}

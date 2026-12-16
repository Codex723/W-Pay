"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AssetListResponse, AssetRecord, AssetRiskLevel, AssetType } from "@wpay/types";
import type { WPayApi } from "@wpay/sdk";

const DEFAULT_DECIMALS = 7;
const MAX_DECIMALS = 30;

/** Formats stroops for display without pulling in a formatting library. */
export function formatAmount(stroops: string, decimals = DEFAULT_DECIMALS): string {
  try {
    const value = BigInt(stroops);
    const negative = value < 0n;
    const digits = (negative ? -value : value).toString().padStart(decimals + 1, "0");
    const whole = digits.slice(0, digits.length - decimals);
    const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
  } catch {
    return stroops;
  }
}

export function normalizeAssetDecimals(decimals: unknown): number {
  if (typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= MAX_DECIMALS) {
    return decimals;
  }
  return DEFAULT_DECIMALS;
}

/** Asset identity plus whether the metadata came from the registry. */
export interface AssetIdentity {
  token: string;
  code: string | null;
  issuer: string | null;
  contractId: string | null;
  type: AssetType | null;
  decimals: number;
  verified: boolean;
  riskLevel: AssetRiskLevel;
  trustlineRequired: boolean;
  label: string;
  network: string;
  /** True when the token matched an entry returned by GET /v1/assets. */
  known: boolean;
  /** False when the catalogue request failed and no cached metadata is available. */
  metadataAvailable: boolean;
}

export type AssetCatalogueStatus = "loading" | "ready" | "error";

export interface AssetCatalogue {
  status: AssetCatalogueStatus;
  network: string | null;
  error: string | null;
  assets: AssetRecord[];
  metadataAvailable: boolean;
  resolve: (token: string) => AssetIdentity;
  reload: () => void;
}

export function unknownAssetIdentity(
  token: string,
  network: string | null,
  metadataAvailable: boolean,
): AssetIdentity {
  const normalized = token.trim();
  return {
    token: normalized,
    code: null,
    issuer: null,
    contractId: normalized.startsWith("C") ? normalized : null,
    type: null,
    decimals: DEFAULT_DECIMALS,
    verified: false,
    riskLevel: "high",
    trustlineRequired: true,
    label: "Unverified asset",
    network: network ?? "unknown",
    known: false,
    metadataAvailable,
  };
}

function identityFromRecord(record: AssetRecord): AssetIdentity {
  return {
    token: record.token,
    code: record.code,
    issuer: record.issuer,
    contractId: record.contractId,
    type: record.type,
    decimals: normalizeAssetDecimals(record.decimals),
    verified: record.verified,
    riskLevel: record.riskLevel,
    trustlineRequired: record.trustlineRequired,
    label: record.label,
    network: record.network,
    known: true,
    metadataAvailable: true,
  };
}

/** Resolves `native`, SAC addresses and issuer ids against a loaded registry. */
export function resolveAssetIdentity(
  token: string,
  catalogue: { network: string | null; items: AssetRecord[] | null },
): AssetIdentity {
  const normalized = token.trim();
  const items = catalogue.items ?? [];
  const match = items.find(
    (item) =>
      item.token === normalized ||
      (item.contractId !== null && item.contractId === normalized) ||
      (item.issuer !== null && item.issuer === normalized),
  );
  if (match) return identityFromRecord(match);
  return unknownAssetIdentity(normalized, catalogue.network, catalogue.items !== null);
}

export function formatAssetAmount(
  stroops: string,
  asset: { decimals?: number } | null | undefined,
): string {
  return formatAmount(stroops, normalizeAssetDecimals(asset?.decimals));
}

export type AssetWarning =
  | "metadata-unavailable"
  | "unknown-asset"
  | "unverified-asset"
  | "high-risk"
  | "medium-risk";

export interface AssetWarningDescription {
  code: AssetWarning;
  message: string;
}

export function assetWarning(
  asset: Pick<AssetIdentity, "metadataAvailable" | "known" | "code" | "verified" | "riskLevel">,
): AssetWarningDescription | null {
  if (!asset.metadataAvailable) {
    return {
      code: "metadata-unavailable",
      message:
        "Asset metadata is unavailable, so this token has not been checked against the W-Pay asset registry.",
    };
  }
  if (!asset.known || !asset.code) {
    return {
      code: "unknown-asset",
      message: "Unverified asset: this token is not in the W-Pay asset registry.",
    };
  }
  if (!asset.verified) {
    return {
      code: "unverified-asset",
      message: "Unverified asset: the issuer is not verified in the W-Pay asset registry.",
    };
  }
  if (asset.riskLevel === "high") {
    return {
      code: "high-risk",
      message: "High-risk asset: confirm the issuer before sending funds.",
    };
  }
  if (asset.riskLevel === "medium") {
    return {
      code: "medium-risk",
      message: "Medium-risk asset: review the issuer before sending funds.",
    };
  }
  return null;
}

export const MIXED_ASSET_NOTICE =
  "Totals aggregate every asset in this account. They are displayed in 7-decimal stroop units and are not a single-asset balance.";

/** Builds a resolver for a loaded catalogue or an explicit error/loading state. */
export function createAssetCatalogue(
  response: AssetListResponse | null,
  options: { status?: AssetCatalogueStatus; error?: string | null; reload?: () => void } = {},
): AssetCatalogue {
  const status = options.status ?? (response ? "ready" : "loading");
  const items = response?.items ?? null;
  const network = response?.network ?? null;
  return {
    status,
    network,
    error: options.error ?? null,
    assets: response?.items ?? [],
    metadataAvailable: items !== null,
    resolve: (token: string) => resolveAssetIdentity(token, { network, items }),
    reload: options.reload ?? (() => {}),
  };
}

const responseCache = new WeakMap<WPayApi, AssetListResponse>();

/**
 * Loads GET /v1/assets once per API client (session/network) and caches the
 * result. Failures leave financial tables renderable with explicit unknown
 * token states instead of blanking them.
 */
export function useAssetCatalogue(api: WPayApi | null, enabled = true): AssetCatalogue {
  const cached = api ? responseCache.get(api) ?? null : null;
  const [response, setResponse] = useState<AssetListResponse | null>(cached);
  const [status, setStatus] = useState<AssetCatalogueStatus>(cached ? "ready" : "loading");
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!api || !enabled) {
      if (!response) setStatus("loading");
      return;
    }
    const cachedResponse = responseCache.get(api);
    if (cachedResponse && nonce === 0) {
      setResponse(cachedResponse);
      setStatus("ready");
      return;
    }
    let active = true;
    setError(null);
    if (!response) setStatus("loading");
    api.assets
      .list()
      .then((result) => {
        responseCache.set(api, result);
        if (!active) return;
        setResponse(result);
        setStatus("ready");
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "failed to load asset metadata");
        setStatus("error");
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, enabled, nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  return useMemo(
    () =>
      createAssetCatalogue(response, {
        status: !enabled && !response ? "loading" : status,
        error,
        reload,
      }),
    [response, status, error, enabled, reload],
  );
}

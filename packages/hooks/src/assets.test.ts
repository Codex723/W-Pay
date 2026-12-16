import { describe, expect, it } from "vitest";
import type { AssetRecord } from "@wpay/types";
import {
  MIXED_ASSET_NOTICE,
  assetWarning,
  createAssetCatalogue,
  formatAmount,
  formatAssetAmount,
  normalizeAssetDecimals,
  resolveAssetIdentity,
  unknownAssetIdentity,
} from "./assets";

const XLM: AssetRecord = {
  network: "testnet",
  token: "native",
  code: "XLM",
  issuer: null,
  contractId: null,
  type: "native",
  decimals: 7,
  verified: true,
  riskLevel: "low",
  trustlineRequired: false,
  label: "Stellar Lumens",
};

const USDC: AssetRecord = {
  network: "testnet",
  token: "CUSDC",
  code: "USDC",
  issuer: "GISSUER",
  contractId: "CUSDC",
  type: "credit_alphanum4",
  decimals: 6,
  verified: true,
  riskLevel: "low",
  trustlineRequired: true,
  label: "USD Coin",
};

describe("asset helpers", () => {
  it("formats amounts with the asset decimals and validates malformed metadata", () => {
    expect(formatAssetAmount("123456", { decimals: 2 })).toBe("1234.56");
    expect(formatAssetAmount("123456", { decimals: 6 })).toBe("0.123456");
    expect(formatAssetAmount("10000000", { decimals: 7 })).toBe("1");
    expect(formatAssetAmount("42", { decimals: 0 })).toBe("42");
    expect(formatAssetAmount("1234567", null)).toBe("0.1234567");
    expect(formatAssetAmount("123456", { decimals: -1 })).toBe("0.0123456");
    expect(formatAssetAmount("123456", { decimals: 99 })).toBe("0.0123456");
    expect(normalizeAssetDecimals(undefined)).toBe(7);
    expect(formatAmount("not-a-number")).toBe("not-a-number");
  });

  it("resolves tokens by stored token, contract id and issuer without inferring tickers", () => {
    const catalogue = { network: "testnet", items: [XLM, USDC] };
    expect(resolveAssetIdentity("native", catalogue)).toMatchObject({
      code: "XLM",
      verified: true,
      known: true,
      network: "testnet",
    });
    expect(resolveAssetIdentity("CUSDC", catalogue).code).toBe("USDC");
    expect(resolveAssetIdentity("GISSUER", catalogue).code).toBe("USDC");
  });

  it("returns an explicit unknown identity for unregistered contracts", () => {
    const unknown = resolveAssetIdentity("CUNREGISTERED", {
      network: "testnet",
      items: [XLM],
    });
    expect(unknown).toMatchObject({
      token: "CUNREGISTERED",
      code: null,
      issuer: null,
      contractId: "CUNREGISTERED",
      verified: false,
      riskLevel: "high",
      known: false,
      metadataAvailable: true,
      network: "testnet",
    });
    expect(unknown.code).toBeNull();
    expect(assetWarning(unknown)?.message).toMatch(/not in the W-Pay asset registry/i);
  });

  it("marks tokens unverified when the catalogue failed to load", () => {
    const unknown = resolveAssetIdentity("native", { network: null, items: null });
    expect(unknown.metadataAvailable).toBe(false);
    expect(unknown.network).toBe("unknown");
    expect(unknown.code).toBeNull();
    expect(unknownAssetIdentity("CABC", "testnet", true).contractId).toBe("CABC");
    expect(unknownAssetIdentity("GABC", "testnet", true).contractId).toBeNull();
    expect(assetWarning(unknown)?.code).toBe("metadata-unavailable");
  });

  it("describes registry verification, risk and catalogue states", () => {
    expect(assetWarning({ ...XLM, known: true, metadataAvailable: true })).toBeNull();
    expect(
      assetWarning({ ...USDC, known: true, metadataAvailable: true, verified: false })?.code,
    ).toBe("unverified-asset");
    expect(
      assetWarning({ ...USDC, known: true, metadataAvailable: true, riskLevel: "high" })?.code,
    ).toBe("high-risk");
    expect(
      assetWarning({ ...USDC, known: true, metadataAvailable: true, riskLevel: "medium" })?.code,
    ).toBe("medium-risk");
  });

  it("builds loading, ready and error catalogues without dropping financial rows", () => {
    const loading = createAssetCatalogue(null);
    expect(loading.status).toBe("loading");
    expect(loading.metadataAvailable).toBe(false);
    expect(loading.resolve("native").known).toBe(false);

    const ready = createAssetCatalogue({ network: "testnet", items: [XLM] });
    expect(ready.status).toBe("ready");
    expect(ready.resolve("native").code).toBe("XLM");

    const failed = createAssetCatalogue(null, { status: "error", error: "HTTP 503" });
    expect(failed.status).toBe("error");
    expect(failed.error).toBe("HTTP 503");
    expect(failed.resolve("native").metadataAvailable).toBe(false);
    expect(MIXED_ASSET_NOTICE).toMatch(/not a single-asset balance/i);
  });
});

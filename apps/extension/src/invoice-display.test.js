import { describe, expect, it } from "vitest";
import {
  assetWarning,
  buildInvoiceViewModel,
  formatAssetAmount,
  normalizeDecimals,
  resolveInvoiceAsset,
  shortAddress,
} from "./invoice-display.js";

const VERIFIED_INVOICE = {
  number: "INV-202612-ABC123",
  token: "CUSDC",
  amount: "123456",
  fee: "3086",
  net: "120370",
  status: "OPEN",
  merchantName: "Corner Shop",
  merchantWebsite: "https://shop.example",
  merchantDescription: "Coffee and snacks",
  asset: {
    network: "testnet",
    token: "CUSDC",
    code: "USDC",
    issuer: "GISSUERADDRESS",
    contractId: "CUSDC",
    type: "credit_alphanum4",
    decimals: 6,
    verified: true,
    riskLevel: "low",
    trustlineRequired: true,
    label: "USD Coin",
  },
};

describe("extension invoice display", () => {
  it("formats invoice amounts with the asset decimals", () => {
    expect(formatAssetAmount("123456", 2)).toBe("1234.56");
    expect(formatAssetAmount("123456", 6)).toBe("0.123456");
    expect(formatAssetAmount("10000000", 7)).toBe("1");
    expect(formatAssetAmount("123456", 0)).toBe("123456");
    expect(formatAssetAmount("42", -4)).toBe("0.0000042");
    expect(formatAssetAmount("42", 100)).toBe("0.0000042");
    expect(normalizeDecimals("6")).toBe(7);
    expect(formatAssetAmount("not-a-number", 6)).toBe("not-a-number");
  });

  it("shows merchant branding and the resolved verified asset", () => {
    const view = buildInvoiceViewModel(VERIFIED_INVOICE);
    expect(view.merchantName).toBe("Corner Shop");
    expect(view.merchantWebsite).toBe("https://shop.example/");
    expect(view.merchantDescription).toBe("Coffee and snacks");
    expect(view.amountText).toBe("0.123456");
    expect(view.feeText).toBe("0.003086");
    expect(view.netText).toBe("0.12037");
    expect(view.assetSummary).toContain("USDC");
    expect(view.assetSummary).toContain("testnet");
    expect(view.verified).toBe(true);
    expect(view.warning).toBeNull();
  });

  it("warns about unknown tokens without inventing a ticker", () => {
    const contract = "CUNKNOWNASSETADDRESS1234567890";
    const view = buildInvoiceViewModel({
      ...VERIFIED_INVOICE,
      number: "INV-202612-UNK001",
      token: contract,
      amount: "1234567",
      asset: {
        network: "testnet",
        token: contract,
        code: null,
        issuer: null,
        contractId: contract,
        type: null,
        decimals: 7,
        verified: false,
        riskLevel: "high",
        trustlineRequired: true,
        label: "Unverified asset",
      },
    });
    expect(view.amountText).toBe("0.1234567");
    expect(view.assetSummary).toContain("Unverified asset");
    expect(view.assetSummary).toContain(shortAddress(contract));
    expect(view.assetSummary).toContain("testnet");
    expect(view.verified).toBe(false);
    expect(view.warning).toMatch(/not in the W-Pay asset registry/i);
    expect(resolveInvoiceAsset(VERIFIED_INVOICE).code).toBe("USDC");
  });

  it("warns when asset metadata is missing entirely", () => {
    const view = buildInvoiceViewModel({
      number: "INV-202612-OLD001",
      token: "native",
      amount: "25000000",
      status: "OPEN",
      asset: undefined,
    });
    expect(view.asset.metadataAvailable).toBe(false);
    expect(view.assetSummary).toContain("Unverified asset");
    expect(view.assetSummary).toContain("unknown");
    expect(view.warning).toMatch(/metadata is unavailable/i);
    expect(assetWarning(view.asset)).toMatch(/metadata is unavailable/i);
  });

  it("rejects unsafe merchant websites and warns about unverified issuers", () => {
    const view = buildInvoiceViewModel({
      ...VERIFIED_INVOICE,
      merchantWebsite: "javascript:alert(1)",
      asset: { ...VERIFIED_INVOICE.asset, verified: false },
    });
    expect(view.merchantWebsite).toBeNull();
    expect(view.verified).toBe(false);
    expect(view.warning).toMatch(/issuer is not verified/i);
  });
});

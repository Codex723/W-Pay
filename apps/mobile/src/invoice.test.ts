import { describe, expect, it } from "vitest";
import {
  buildCheckoutLink,
  isValidInvoiceNumber,
  lookupValidationError,
  normalizeInvoiceNumber,
  readInvoiceDeepLink,
  safeWebsiteUrl,
} from "./invoice";

describe("invoice deep links", () => {
  it("normalizes a valid ?invoice= parameter", () => {
    expect(readInvoiceDeepLink("?invoice=%20inv-202612-a1b2c3%20")).toEqual({
      number: "INV-202612-A1B2C3",
      error: null,
    });
  });

  it("returns no result when no invoice parameter is present", () => {
    expect(readInvoiceDeepLink("")).toEqual({ number: null, error: null });
    expect(readInvoiceDeepLink("?link=shop")).toEqual({ number: null, error: null });
  });

  it("rejects malformed deep links with a clear error", () => {
    expect(readInvoiceDeepLink("?invoice=")).toEqual({
      number: null,
      error: "The invoice link is missing an invoice number.",
    });
    const malformed = readInvoiceDeepLink("?invoice=hello");
    expect(malformed.number).toBeNull();
    expect(malformed.error).toContain("not valid");
    expect(malformed.error).toContain("INV-202612-ABC1234567890DEF");
  });

  it("validates and normalizes lookup form values", () => {
    expect(isValidInvoiceNumber("inv-202612-a1b2c3")).toBe(true);
    expect(normalizeInvoiceNumber(" inv-202612-a1b2c3 ")).toBe("INV-202612-A1B2C3");
    expect(isValidInvoiceNumber("INV-2026-A1B2C3")).toBe(false);
    expect(lookupValidationError("")).toBe("Enter an invoice number.");
    expect(lookupValidationError("123")).toContain("valid invoice number");
    expect(lookupValidationError("INV-202612-A1B2C3")).toBeNull();
  });

  it("accepts and normalizes the 16-hex invoice number format", () => {
    expect(isValidInvoiceNumber("inv-202612-a1b2c3d4e5f60718")).toBe(true);
    expect(normalizeInvoiceNumber(" inv-202612-a1b2c3d4e5f60718 ")).toBe(
      "INV-202612-A1B2C3D4E5F60718",
    );
    expect(lookupValidationError("INV-202612-A1B2C3D4E5F60718")).toBeNull();
    expect(isValidInvoiceNumber("INV-202612-A1B2C3D4E5F6")).toBe(false);
  });
});

describe("checkout links and merchant websites", () => {
  it("builds a checkout link on the validated origin", () => {
    expect(buildCheckoutLink("https://checkout.wpay.example/", "inv-202612-a1b2c3")).toBe(
      "https://checkout.wpay.example/?invoice=INV-202612-A1B2C3",
    );
  });

  it("only allows http(s) merchant websites", () => {
    expect(safeWebsiteUrl("https://merchant.example/shop")).toBe("https://merchant.example/shop");
    expect(safeWebsiteUrl("javascript:alert(1)")).toBeNull();
    expect(safeWebsiteUrl("not a url")).toBeNull();
    expect(safeWebsiteUrl(null)).toBeNull();
  });
});

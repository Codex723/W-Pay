import { describe, expect, it } from "vitest";
import { resolveCheckoutBaseUrl } from "./config";

describe("resolveCheckoutBaseUrl", () => {
  it("normalizes a valid https origin", () => {
    expect(resolveCheckoutBaseUrl("https://pay.wpay.example/", "VITE_CHECKOUT_URL")).toEqual({
      url: "https://pay.wpay.example",
      error: null,
    });
  });

  it("allows plain http only for localhost development", () => {
    expect(resolveCheckoutBaseUrl("http://localhost:3000")).toEqual({
      url: "http://localhost:3000",
      error: null,
    });
    expect(resolveCheckoutBaseUrl("http://127.0.0.1:3000").error).toBeNull();
    const rejected = resolveCheckoutBaseUrl("http://pay.wpay.example");
    expect(rejected.url).toBe("https://configuration-required.invalid");
    expect(rejected.error).toContain("must use https");
  });

  it("rejects malformed, non-http and non-origin values", () => {
    for (const value of [
      "not a url",
      "ftp://pay.wpay.example",
      "https://user:pass@pay.wpay.example",
      "https://pay.wpay.example/checkout",
      "https://pay.wpay.example/?invoice=1",
      "https://pay.wpay.example/#frag",
    ]) {
      const result = resolveCheckoutBaseUrl(value, "VITE_CHECKOUT_URL");
      expect(result.error, value).toBeTruthy();
      expect(result.url).toBe("https://configuration-required.invalid");
    }
  });

  it("falls back to the local checkout only on loopback hosts", () => {
    expect(resolveCheckoutBaseUrl(undefined, "VITE_CHECKOUT_URL", "localhost")).toEqual({
      url: "http://localhost:3000",
      error: null,
    });
    expect(resolveCheckoutBaseUrl("", "VITE_CHECKOUT_URL", "localhost")).toEqual({
      url: "http://localhost:3000",
      error: null,
    });
  });

  it("surfaces a visible error instead of a hardcoded production fallback", () => {
    const result = resolveCheckoutBaseUrl(undefined, "VITE_CHECKOUT_URL", "mobile.wpay.example");
    expect(result.url).toBe("https://configuration-required.invalid");
    expect(result.error).toContain("VITE_CHECKOUT_URL is not configured");
  });
});

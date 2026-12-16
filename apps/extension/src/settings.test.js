import { describe, expect, it } from "vitest";
import {
  LEGACY_CHECKOUT_ORIGIN,
  SETTINGS_VERSION,
  buildCheckoutLink,
  buildInvoiceApiUrl,
  loadSettings,
  migrateSettings,
  resolveApiBaseUrl,
  resolveCheckoutBaseUrl,
  saveSettings,
  validateApiUrl,
  validateCheckoutUrl,
  validateSettingsInput,
} from "./settings.js";

/**
 * @typedef {{
 *   get: (keys: string[]) => Promise<Record<string, unknown>>;
 *   set: (items: Record<string, unknown>) => Promise<void>;
 * }} StorageLike
 */

/**
 * @param {Record<string, unknown>} [initial]
 * @returns {StorageLike & { data: Record<string, unknown> }}
 */
function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(keys) {
      /** @type {Record<string, unknown>} */
      const result = {};
      for (const key of keys) {
        if (key in data) result[key] = data[key];
      }
      return result;
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

describe("origin validation", () => {
  it("accepts and normalizes https origins", () => {
    expect(validateApiUrl("https://api.example.com/")).toEqual({
      origin: "https://api.example.com",
      error: null,
    });
    expect(validateCheckoutUrl(" https://pay.example.com/ ")).toEqual({
      origin: "https://pay.example.com",
      error: null,
    });
  });

  it("allows http only for localhost development origins", () => {
    expect(validateApiUrl("http://localhost:4000")).toEqual({
      origin: "http://localhost:4000",
      error: null,
    });
    expect(validateCheckoutUrl("http://127.0.0.1:3000").error).toBeNull();
    const rejected = validateApiUrl("http://api.example.com");
    expect(rejected.origin).toBe("");
    expect(rejected.error).toContain("must use https");
  });

  it("rejects missing, malformed, credential and non-origin values", () => {
    expect(validateApiUrl("").error).toBe("Enter API base URL.");
    expect(validateCheckoutUrl(" ").error).toBe("Enter checkout origin.");
    expect(validateApiUrl("not a url").error).toContain("full URL");
    expect(validateApiUrl("ftp://api.example.com").error).toContain("http or https");
    expect(validateApiUrl("https://user:pass@api.example.com").error).toContain("credentials");
    for (const value of [
      "https://api.example.com/v1",
      "https://api.example.com/?x=1",
      "https://api.example.com/#hash",
    ]) {
      expect(validateApiUrl(value).error, value).toContain("origin without a path");
    }
  });

  it("allows empty optional fields while validating non-empty ones", () => {
    expect(validateSettingsInput({ apiUrl: "", webUrl: "" })).toEqual({
      apiUrl: "",
      webUrl: "",
      errors: {},
    });
    const invalid = validateSettingsInput({
      apiUrl: "http://api.example.com",
      webUrl: "https://pay.example.com/path",
    });
    expect(invalid.errors.apiUrl).toContain("https");
    expect(invalid.errors.webUrl).toContain("origin");
  });
});

describe("settings persistence and migration", () => {
  it("clears the legacy hardcoded checkout default during migration", () => {
    const { settings, changed } = migrateSettings({
      apiUrl: "https://api.example.com/",
      webUrl: LEGACY_CHECKOUT_ORIGIN,
    });
    expect(changed).toBe(true);
    expect(settings).toEqual({
      apiUrl: "https://api.example.com",
      webUrl: "",
      settingsVersion: SETTINGS_VERSION,
    });
  });

  it("preserves explicit custom origins and normalizes them", () => {
    const { settings } = migrateSettings({
      apiUrl: "https://api.example.com/",
      webUrl: "https://checkout.example.com/",
      settingsVersion: 1,
    });
    expect(settings.apiUrl).toBe("https://api.example.com");
    expect(settings.webUrl).toBe("https://checkout.example.com");
    const again = migrateSettings(settings);
    expect(again.changed).toBe(false);
    expect(again.settings).toEqual(settings);
  });

  it("loads settings and persists the migration once", async () => {
    const storage = memoryStorage({ webUrl: LEGACY_CHECKOUT_ORIGIN, apiUrl: "" });
    const loaded = await loadSettings(storage);
    expect(loaded.webUrl).toBe("");
    expect(loaded.settingsVersion).toBe(SETTINGS_VERSION);
    expect(storage.data.webUrl).toBe("");
    expect(storage.data.settingsVersion).toBe(SETTINGS_VERSION);
  });

  it("saves normalized settings and refuses invalid values", async () => {
    const storage = memoryStorage();
    const saved = await saveSettings(storage, {
      apiUrl: "https://api.example.com/",
      webUrl: "https://pay.example.com/",
    });
    expect(saved.saved).toBe(true);
    expect(storage.data).toEqual({
      apiUrl: "https://api.example.com",
      webUrl: "https://pay.example.com",
      settingsVersion: SETTINGS_VERSION,
    });

    const rejected = await saveSettings(storage, {
      apiUrl: "http://api.example.com",
      webUrl: "https://pay.example.com",
    });
    expect(rejected.saved).toBe(false);
    expect(rejected.errors.apiUrl).toContain("https");
    expect(storage.data.apiUrl).toBe("https://api.example.com");
  });
});

describe("lookup and checkout links", () => {
  it("requires configured origins at use time without a fallback", () => {
    expect(resolveApiBaseUrl("")).toEqual({
      url: "",
      error: "Enter API base URL.",
    });
    expect(resolveCheckoutBaseUrl("http://pay.example.com").error).toContain("https");
    expect(resolveCheckoutBaseUrl("https://pay.example.com/")).toEqual({
      url: "https://pay.example.com",
      error: null,
    });
  });

  it("builds encoded API URLs and checkout links on the validated origin", () => {
    expect(buildInvoiceApiUrl("https://api.example.com/", " inv-202612-a1b2c3 ")).toBe(
      "https://api.example.com/v1/invoices/public/INV-202612-A1B2C3",
    );
    expect(buildCheckoutLink("https://pay.example.com/", "inv-202612-a1b2c3")).toBe(
      "https://pay.example.com/?invoice=INV-202612-A1B2C3",
    );
  });
});

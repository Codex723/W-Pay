export const LEGACY_CHECKOUT_ORIGIN = "https://wpay-web.vercel.app";
export const SETTINGS_VERSION = 2;

/**
 * @typedef {{ apiUrl: string; webUrl: string; settingsVersion: number }} StoredSettings
 * @typedef {{ origin: string; error: string | null }} OriginResult
 * @typedef {{ apiUrl?: string; webUrl?: string }} FieldErrors
 */

/**
 * @param {string} hostname
 */
function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

/**
 * Validates and normalizes an http(s) origin. Paths, queries, fragments and
 * embedded credentials are rejected because the extension appends its own API
 * paths and builds checkout links from this origin.
 *
 * @param {unknown} value
 * @param {string} label
 * @param {{ required?: boolean }} [options]
 * @returns {OriginResult}
 */
export function validateOrigin(value, label, options = {}) {
  if (typeof value !== "string" || !value.trim()) {
    if (options.required === false) return { origin: "", error: null };
    return { origin: "", error: `Enter ${label}.` };
  }
  const trimmed = value.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { origin: "", error: `${label} must be a full URL such as https://pay.example.com.` };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { origin: "", error: `${label} must use http or https.` };
  }
  if (parsed.username || parsed.password) {
    return { origin: "", error: `${label} must not include credentials.` };
  }
  if (parsed.search || parsed.hash || (parsed.pathname !== "/" && parsed.pathname !== "")) {
    return {
      origin: "",
      error: `${label} must be an origin without a path, query or hash (for example https://pay.example.com).`,
    };
  }
  if (parsed.protocol === "http:" && !isLoopback(parsed.hostname)) {
    return {
      origin: "",
      error: `${label} must use https. Plain http is only allowed for localhost development.`,
    };
  }
  return { origin: parsed.origin, error: null };
}

/**
 * @param {unknown} value
 * @param {{ required?: boolean }} [options]
 */
export function validateApiUrl(value, options) {
  return validateOrigin(value, "API base URL", options);
}

/**
 * @param {unknown} value
 * @param {{ required?: boolean }} [options]
 */
export function validateCheckoutUrl(value, options) {
  return validateOrigin(value, "checkout origin", options);
}

/**
 * Validates settings form values. Empty fields are allowed while editing so a
 * user can configure one origin first; their absence is reported when the
 * origin is actually needed.
 *
 * @param {{ apiUrl?: unknown; webUrl?: unknown }} input
 * @returns {{ apiUrl: string; webUrl: string; errors: FieldErrors }}
 */
export function validateSettingsInput(input) {
  const api = validateApiUrl(input.apiUrl, { required: false });
  const checkout = validateCheckoutUrl(input.webUrl, { required: false });
  /** @type {FieldErrors} */
  const errors = {};
  if (api.error) errors.apiUrl = api.error;
  if (checkout.error) errors.webUrl = checkout.error;
  return { apiUrl: api.origin, webUrl: checkout.origin, errors };
}

/**
 * Migrates storage written by older builds. Version 1 auto-seeded a hardcoded
 * production checkout origin on install; that implicit fallback is removed so
 * unset configurations stay unset. Explicit custom origins are preserved and
 * valid values are normalized to their origin.
 *
 * @param {unknown} stored
 * @returns {{ settings: StoredSettings; changed: boolean }}
 */
export function migrateSettings(stored) {
  const input = stored && typeof stored === "object" ? /** @type {Record<string, unknown>} */ (stored) : {};
  const version = typeof input.settingsVersion === "number" ? input.settingsVersion : 1;
  let apiUrl = typeof input.apiUrl === "string" ? input.apiUrl.trim() : "";
  let webUrl = typeof input.webUrl === "string" ? input.webUrl.trim() : "";

  if (version < SETTINGS_VERSION && webUrl === LEGACY_CHECKOUT_ORIGIN) {
    webUrl = "";
  }
  const api = validateApiUrl(apiUrl, { required: false });
  if (api.origin) apiUrl = api.origin;
  const checkout = validateCheckoutUrl(webUrl, { required: false });
  if (checkout.origin) webUrl = checkout.origin;

  /** @type {StoredSettings} */
  const settings = { apiUrl, webUrl, settingsVersion: SETTINGS_VERSION };
  const previousApi = typeof input.apiUrl === "string" ? input.apiUrl : "";
  const previousWeb = typeof input.webUrl === "string" ? input.webUrl : "";
  const changed =
    version !== SETTINGS_VERSION ||
    settings.apiUrl !== previousApi ||
    settings.webUrl !== previousWeb;
  return { settings, changed };
}

/**
 * @param {{ get: (keys: string[]) => Promise<Record<string, unknown>>; set: (items: Record<string, unknown>) => Promise<void> }} storage
 * @returns {Promise<StoredSettings>}
 */
export async function loadSettings(storage) {
  const raw = await storage.get(["apiUrl", "webUrl", "settingsVersion"]);
  const { settings, changed } = migrateSettings(raw);
  if (changed) await storage.set(settings);
  return settings;
}

/**
 * @param {{ get: (keys: string[]) => Promise<Record<string, unknown>>; set: (items: Record<string, unknown>) => Promise<void> }} storage
 * @param {{ apiUrl?: unknown; webUrl?: unknown }} input
 * @returns {Promise<{ saved: boolean; settings: StoredSettings; errors: FieldErrors }>}
 */
export async function saveSettings(storage, input) {
  const validated = validateSettingsInput(input);
  /** @type {StoredSettings} */
  const settings = {
    apiUrl: validated.apiUrl,
    webUrl: validated.webUrl,
    settingsVersion: SETTINGS_VERSION,
  };
  const hasErrors = Boolean(validated.errors.apiUrl || validated.errors.webUrl);
  if (hasErrors) return { saved: false, settings, errors: validated.errors };
  await storage.set(settings);
  return { saved: true, settings, errors: {} };
}

/**
 * Resolves the API base URL for an explicit lookup action.
 * @param {unknown} value
 * @returns {{ url: string; error: string | null }}
 */
export function resolveApiBaseUrl(value) {
  const result = validateApiUrl(value);
  return result.error ? { url: "", error: result.error } : { url: result.origin, error: null };
}

/**
 * Resolves the checkout origin before copying a link.
 * @param {unknown} value
 * @returns {{ url: string; error: string | null }}
 */
export function resolveCheckoutBaseUrl(value) {
  const result = validateCheckoutUrl(value);
  return result.error ? { url: "", error: result.error } : { url: result.origin, error: null };
}

/**
 * @param {string} origin
 * @param {string} number
 */
export function buildCheckoutLink(origin, number) {
  const base = origin.replace(/\/+$/, "");
  return `${base}/?invoice=${encodeURIComponent(number.trim().toUpperCase())}`;
}

/**
 * @param {string} apiBase
 * @param {string} number
 */
export function buildInvoiceApiUrl(apiBase, number) {
  const base = apiBase.replace(/\/+$/, "");
  return `${base}/v1/invoices/public/${encodeURIComponent(number.trim().toUpperCase())}`;
}

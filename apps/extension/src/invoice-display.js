/**
 * Pure invoice display helpers shared by the popup UI and unit tests.
 * Unknown contracts are rendered by address; a ticker is never inferred.
 */

const DEFAULT_DECIMALS = 7;
const MAX_DECIMALS = 30;

/**
 * @param {unknown} decimals
 * @returns {number}
 */
export function normalizeDecimals(decimals) {
  return typeof decimals === "number" &&
    Number.isInteger(decimals) &&
    decimals >= 0 &&
    decimals <= MAX_DECIMALS
    ? decimals
    : DEFAULT_DECIMALS;
}

/**
 * @param {string} stroops
 * @param {unknown} [decimals]
 * @returns {string}
 */
export function formatAssetAmount(stroops, decimals = DEFAULT_DECIMALS) {
  try {
    const value = BigInt(stroops);
    const places = normalizeDecimals(decimals);
    const negative = value < 0n;
    const digits = (negative ? -value : value).toString().padStart(places + 1, "0");
    const whole = digits.slice(0, digits.length - places);
    const fraction = digits.slice(digits.length - places).replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
  } catch {
    return String(stroops);
  }
}

/**
 * @param {string} value
 * @returns {string}
 */
export function shortAddress(value) {
  if (value.length <= 14) return value;
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function nonEmptyString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function safeWebsiteUrl(value) {
  const raw = nonEmptyString(value);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * @typedef {object} ResolvedInvoiceAsset
 * @property {string} token
 * @property {string | null} code
 * @property {string | null} issuer
 * @property {string | null} contractId
 * @property {string} network
 * @property {number} decimals
 * @property {boolean} verified
 * @property {string} riskLevel
 * @property {string} label
 * @property {boolean} known
 * @property {boolean} metadataAvailable
 */

/**
 * @param {Record<string, unknown> | null | undefined} invoice
 * @returns {ResolvedInvoiceAsset}
 */
export function resolveInvoiceAsset(invoice) {
  const token = nonEmptyString(invoice?.token) ?? "";
  const supplied =
    invoice?.asset && typeof invoice.asset === "object"
      ? /** @type {Record<string, unknown>} */ (invoice.asset)
      : null;
  if (!supplied) {
    return {
      token,
      code: null,
      issuer: null,
      contractId: token.startsWith("C") ? token : null,
      network: "unknown",
      decimals: DEFAULT_DECIMALS,
      verified: false,
      riskLevel: "high",
      label: "Unverified asset",
      known: false,
      metadataAvailable: false,
    };
  }
  const code = nonEmptyString(supplied.code);
  return {
    token: nonEmptyString(supplied.token) ?? token,
    code,
    issuer: nonEmptyString(supplied.issuer),
    contractId: nonEmptyString(supplied.contractId),
    network: nonEmptyString(supplied.network) ?? "unknown",
    decimals: normalizeDecimals(supplied.decimals),
    verified: supplied.verified === true && code !== null,
    riskLevel: nonEmptyString(supplied.riskLevel) ?? "high",
    label: nonEmptyString(supplied.label) ?? (code ?? "Unverified asset"),
    known: code !== null,
    metadataAvailable: true,
  };
}

/**
 * @param {ResolvedInvoiceAsset} asset
 * @returns {string | null}
 */
export function assetWarning(asset) {
  if (!asset.metadataAvailable) {
    return "Asset metadata is unavailable, so this token has not been checked against the W-Pay asset registry.";
  }
  if (!asset.known || !asset.code) {
    return "Unverified asset: this token is not in the W-Pay asset registry.";
  }
  if (!asset.verified) {
    return "Unverified asset: the issuer is not verified in the W-Pay asset registry.";
  }
  if (asset.riskLevel === "high") {
    return "High-risk asset: confirm the issuer before sending funds.";
  }
  if (asset.riskLevel === "medium") {
    return "Medium-risk asset: review the issuer before sending funds.";
  }
  return null;
}

/**
 * @typedef {object} InvoiceViewModel
 * @property {string} number
 * @property {string} merchantName
 * @property {string | null} merchantWebsite
 * @property {string | null} merchantDescription
 * @property {string} status
 * @property {string} amountText
 * @property {string | null} feeText
 * @property {string | null} netText
 * @property {string} assetSummary
 * @property {boolean} verified
 * @property {string | null} warning
 * @property {string} network
 * @property {ResolvedInvoiceAsset} asset
 */

/**
 * @param {Record<string, unknown>} invoice
 * @returns {InvoiceViewModel}
 */
export function buildInvoiceViewModel(invoice) {
  const asset = resolveInvoiceAsset(invoice);
  const summary = asset.code
    ? `${asset.code} · ${asset.issuer ? `issuer ${shortAddress(asset.issuer)}` : "native"} · ${asset.network}`
    : `Unverified asset · ${shortAddress(asset.token || "unknown")} · ${asset.network}`;
  return {
    number: nonEmptyString(invoice.number) ?? "Unknown invoice",
    merchantName: nonEmptyString(invoice.merchantName) ?? "W-Pay merchant",
    merchantWebsite: safeWebsiteUrl(invoice.merchantWebsite),
    merchantDescription: nonEmptyString(invoice.merchantDescription),
    status: nonEmptyString(invoice.status) ?? "UNKNOWN",
    amountText: formatAssetAmount(String(invoice.amount ?? ""), asset.decimals),
    feeText:
      invoice.fee !== undefined && invoice.fee !== null
        ? formatAssetAmount(String(invoice.fee), asset.decimals)
        : null,
    netText:
      invoice.net !== undefined && invoice.net !== null
        ? formatAssetAmount(String(invoice.net), asset.decimals)
        : null,
    assetSummary: summary,
    verified: asset.verified,
    warning: assetWarning(asset),
    network: asset.network,
    asset,
  };
}

// New invoices use a 16-hex suffix (64 random bits); 6-hex numbers issued
// before the change stay valid so existing invoices can still be looked up.
export const INVOICE_NUMBER_PATTERN = /^INV-\d{6}-(?:[A-F0-9]{6}|[A-F0-9]{16})$/;

export function normalizeInvoiceNumber(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidInvoiceNumber(value: string): boolean {
  return INVOICE_NUMBER_PATTERN.test(normalizeInvoiceNumber(value));
}

export interface DeepLinkResult {
  number: string | null;
  error: string | null;
}

/** Reads `?invoice=NUMBER` for QR codes and shared checkout links. */
export function readInvoiceDeepLink(search: string): DeepLinkResult {
  const raw = new URLSearchParams(search).get("invoice");
  if (raw === null) return { number: null, error: null };
  const number = normalizeInvoiceNumber(raw);
  if (!number) {
    return { number: null, error: "The invoice link is missing an invoice number." };
  }
  if (!isValidInvoiceNumber(number)) {
    return {
      number: null,
      error: "That invoice link is not valid. Invoice numbers look like INV-202612-ABC1234567890DEF.",
    };
  }
  return { number, error: null };
}

/** Returns a user-facing validation message for the invoice lookup form. */
export function lookupValidationError(value: string): string | null {
  const number = normalizeInvoiceNumber(value);
  if (!number) return "Enter an invoice number.";
  if (!isValidInvoiceNumber(number)) {
    return "Enter a valid invoice number, for example INV-202612-ABC1234567890DEF.";
  }
  return null;
}

export function buildCheckoutLink(baseUrl: string, number: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/?invoice=${encodeURIComponent(normalizeInvoiceNumber(number))}`;
}

/** Only http(s) links are rendered as merchant website anchors. */
export function safeWebsiteUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

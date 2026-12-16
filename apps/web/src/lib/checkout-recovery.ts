/**
 * Pending checkout recovery entries. Entries are scoped per invoice number and
 * only ever hold the invoice number, signed transaction hash and submission
 * timestamp — never wallet secrets or signed XDR.
 */
export const CHECKOUT_RECOVERY_TTL_MS = 24 * 60 * 60 * 1000;
export const CHECKOUT_RECOVERY_PREFIX = "wpay.checkout.pending.";

export interface PendingCheckout {
  invoiceNumber: string;
  txHash: string;
  submittedAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeInvoiceNumber(value: string): string {
  return value.trim().toUpperCase();
}

export function checkoutRecoveryKey(invoiceNumber: string): string {
  return `${CHECKOUT_RECOVERY_PREFIX}${normalizeInvoiceNumber(invoiceNumber)}`;
}

const TX_HASH_PATTERN = /^[0-9a-f]{64}$/i;
const CLOCK_SKEW_MS = 60_000;

function parsePending(
  raw: string | null,
  invoiceNumber: string,
  now: number,
): PendingCheckout | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const candidate = parsed as Record<string, unknown>;
  if (candidate.invoiceNumber !== invoiceNumber) return null;
  if (typeof candidate.txHash !== "string" || !TX_HASH_PATTERN.test(candidate.txHash)) {
    return null;
  }
  if (
    typeof candidate.submittedAt !== "number" ||
    !Number.isFinite(candidate.submittedAt) ||
    candidate.submittedAt <= 0
  ) {
    return null;
  }
  if (candidate.submittedAt > now + CLOCK_SKEW_MS) return null;
  if (now - candidate.submittedAt > CHECKOUT_RECOVERY_TTL_MS) return null;
  return {
    invoiceNumber,
    txHash: candidate.txHash.toLowerCase(),
    submittedAt: candidate.submittedAt,
  };
}

/** Persists a pending transaction hash for the invoice. Returns null on failure. */
export function savePendingCheckout(
  invoiceNumber: string,
  txHash: string,
  submittedAt = Date.now(),
  storage: StorageLike | null = browserStorage(),
): PendingCheckout | null {
  const normalized = normalizeInvoiceNumber(invoiceNumber);
  if (!normalized || !TX_HASH_PATTERN.test(txHash)) return null;
  if (!Number.isFinite(submittedAt) || submittedAt <= 0) return null;
  if (!storage) return null;
  const entry: PendingCheckout = {
    invoiceNumber: normalized,
    txHash: txHash.toLowerCase(),
    submittedAt,
  };
  try {
    storage.setItem(checkoutRecoveryKey(normalized), JSON.stringify(entry));
    return entry;
  } catch {
    return null;
  }
}

/**
 * Reads the pending entry for an invoice, removing corrupt or expired entries
 * so they cannot be mistaken for a recoverable transaction.
 */
export function readPendingCheckout(
  invoiceNumber: string,
  now = Date.now(),
  storage: StorageLike | null = browserStorage(),
): PendingCheckout | null {
  const normalized = normalizeInvoiceNumber(invoiceNumber);
  if (!normalized || !storage) return null;
  const key = checkoutRecoveryKey(normalized);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  const pending = parsePending(raw, normalized, now);
  if (!pending) {
    try {
      storage.removeItem(key);
    } catch {
      // Storage is unavailable; nothing else to clean up.
    }
  }
  return pending;
}

export function clearPendingCheckout(
  invoiceNumber: string,
  storage: StorageLike | null = browserStorage(),
): void {
  const normalized = normalizeInvoiceNumber(invoiceNumber);
  if (!normalized || !storage) return;
  try {
    storage.removeItem(checkoutRecoveryKey(normalized));
  } catch {
    // Storage is unavailable; nothing else to clean up.
  }
}

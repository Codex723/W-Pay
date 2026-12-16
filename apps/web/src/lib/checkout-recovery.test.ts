import { describe, expect, it } from "vitest";
import {
  CHECKOUT_RECOVERY_TTL_MS,
  checkoutRecoveryKey,
  clearPendingCheckout,
  readPendingCheckout,
  savePendingCheckout,
  type StorageLike,
} from "./checkout-recovery";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("checkout recovery storage", () => {
  it("round-trips a pending transaction per invoice", () => {
    const storage = new MemoryStorage();
    const now = 1_700_000_000_000;
    const saved = savePendingCheckout("inv-1", HASH_A, now, storage);
    expect(saved).toEqual({ invoiceNumber: "INV-1", txHash: HASH_A, submittedAt: now });
    expect(readPendingCheckout("INV-1", now + 1000, storage)).toEqual(saved);
    expect(storage.getItem(checkoutRecoveryKey("inv-1"))).toContain(HASH_A);
  });

  it("isolates invoices so one entry cannot overwrite another", () => {
    const storage = new MemoryStorage();
    const now = 1_700_000_000_000;
    savePendingCheckout("INV-A", HASH_A, now, storage);
    savePendingCheckout("INV-B", HASH_B, now, storage);
    expect(readPendingCheckout("INV-A", now, storage)?.txHash).toBe(HASH_A);
    expect(readPendingCheckout("INV-B", now, storage)?.txHash).toBe(HASH_B);
    clearPendingCheckout("INV-A", storage);
    expect(readPendingCheckout("INV-A", now, storage)).toBeNull();
    expect(readPendingCheckout("INV-B", now, storage)?.txHash).toBe(HASH_B);
  });

  it("expires entries after the recovery window and removes them", () => {
    const storage = new MemoryStorage();
    const now = 1_700_000_000_000;
    savePendingCheckout("INV-EXP", HASH_A, now, storage);
    expect(now + CHECKOUT_RECOVERY_TTL_MS).toBeGreaterThan(now);
    expect(readPendingCheckout("INV-EXP", now + CHECKOUT_RECOVERY_TTL_MS, storage)).not.toBeNull();
    expect(readPendingCheckout("INV-EXP", now + CHECKOUT_RECOVERY_TTL_MS + 1, storage)).toBeNull();
    expect(storage.getItem(checkoutRecoveryKey("INV-EXP"))).toBeNull();
  });

  it("ignores and clears corrupt or mismatched entries", () => {
    const storage = new MemoryStorage();
    const now = 1_700_000_000_000;
    const key = checkoutRecoveryKey("INV-BAD");

    storage.setItem(key, "{not json");
    expect(readPendingCheckout("INV-BAD", now, storage)).toBeNull();
    expect(storage.getItem(key)).toBeNull();

    storage.setItem(key, JSON.stringify({ invoiceNumber: "INV-BAD", txHash: "short", submittedAt: now }));
    expect(readPendingCheckout("INV-BAD", now, storage)).toBeNull();

    storage.setItem(
      key,
      JSON.stringify({ invoiceNumber: "INV-OTHER", txHash: HASH_A, submittedAt: now }),
    );
    expect(readPendingCheckout("INV-BAD", now, storage)).toBeNull();

    storage.setItem(
      key,
      JSON.stringify({ invoiceNumber: "INV-BAD", txHash: HASH_A, submittedAt: "yesterday" }),
    );
    expect(readPendingCheckout("INV-BAD", now, storage)).toBeNull();

    storage.setItem(
      key,
      JSON.stringify({ invoiceNumber: "INV-BAD", txHash: HASH_A, submittedAt: now + 10 * 60_000 }),
    );
    expect(readPendingCheckout("INV-BAD", now, storage)).toBeNull();
  });

  it("tolerates missing or throwing storage", () => {
    const now = 1_700_000_000_000;
    expect(savePendingCheckout("INV-1", HASH_A, now, null)).toBeNull();
    expect(readPendingCheckout("INV-1", now, null)).toBeNull();
    expect(() => clearPendingCheckout("INV-1", null)).not.toThrow();

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(savePendingCheckout("INV-1", HASH_A, now, throwing)).toBeNull();
    expect(readPendingCheckout("INV-1", now, throwing)).toBeNull();
    expect(() => clearPendingCheckout("INV-1", throwing)).not.toThrow();
  });

  it("rejects invalid hashes and invoice numbers instead of persisting them", () => {
    const storage = new MemoryStorage();
    expect(savePendingCheckout("INV-1", "not-a-hash", 1_700_000_000_000, storage)).toBeNull();
    expect(savePendingCheckout("", HASH_A, 1_700_000_000_000, storage)).toBeNull();
    expect(savePendingCheckout("INV-1", HASH_A, 0, storage)).toBeNull();
    expect(storage.values.size).toBe(0);
  });
});

import { describe, expect, it, vi } from "vitest";
import { ensureHostPermission, hostOriginPattern } from "./permissions.js";

describe("host permissions", () => {
  it("builds an exact-origin match pattern", () => {
    expect(hostOriginPattern("https://api.example.com")).toBe("https://api.example.com/*");
  });

  it("does not prompt when the exact API origin is already granted", async () => {
    const contains = vi.fn(async () => true);
    const request = vi.fn(async () => true);
    await expect(
      ensureHostPermission("https://api.example.com", { contains, request }),
    ).resolves.toEqual({ granted: true });
    expect(contains).toHaveBeenCalledWith({ origins: ["https://api.example.com/*"] });
    expect(request).not.toHaveBeenCalled();
  });

  it("requests only the validated API origin and succeeds when granted", async () => {
    const contains = vi.fn(async () => false);
    const request = vi.fn(async () => true);
    await expect(
      ensureHostPermission("https://api.example.com", { contains, request }),
    ).resolves.toEqual({ granted: true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({ origins: ["https://api.example.com/*"] });
  });

  it("reports an actionable error when permission is denied", async () => {
    const contains = vi.fn(async () => false);
    const request = vi.fn(async () => false);
    await expect(
      ensureHostPermission("https://api.example.com", { contains, request }),
    ).rejects.toThrow(/Host access to https:\/\/api\.example\.com was denied/);
    await expect(
      ensureHostPermission("https://api.example.com", { contains, request }),
    ).rejects.toThrow(/Site access settings/);
  });

  it("wraps permission API failures with the requested origin", async () => {
    const contains = vi.fn(async () => false);
    const request = vi.fn(async () => {
      throw new Error("user gesture required");
    });
    await expect(
      ensureHostPermission("https://api.example.com", { contains, request }),
    ).rejects.toThrow(/Could not request host access to https:\/\/api\.example\.com: user gesture required/);
  });

  it("rejects a malformed origin before touching permissions", async () => {
    const contains = vi.fn(async () => false);
    const request = vi.fn(async () => true);
    await expect(
      ensureHostPermission("https://api.example.com/path", { contains, request }),
    ).rejects.toThrow(/valid API origin/);
    expect(contains).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
});

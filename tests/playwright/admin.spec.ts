import { expect, test, type Page } from "@playwright/test";

const API = "http://localhost:4100";
const WALLET = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const SESSION = {
  accessToken: "playwright-admin-token",
  expiresIn: 900,
  refreshExpiresIn: 604_800,
  csrfToken: "playwright-csrf",
  user: {
    id: "usr_admin",
    email: "operator@wpay.test",
    role: "OPERATOR",
    stellarAddress: WALLET,
    displayName: null,
  },
};
const MERCHANT = {
  id: "mer_admin",
  name: "Indexed Store",
  ownerAddress: WALLET,
  settlementAddress: WALLET,
  status: "ACTIVE",
  feeBps: 250,
  registryId: "7",
  createdAt: new Date().toISOString(),
};
const HEALTH = {
  status: "ok",
  uptimeSeconds: 120,
  version: "0.1.0",
  database: "up",
  soroban: "up",
  redis: "up",
  indexer: { status: "up", lagSeconds: 4, checkpoints: 1, unresolvedFailures: 2 },
  contracts: { paymentRouter: true, refundManager: true },
};
const CONTRACT = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

async function mockAdmin(page: Page, role: "OPERATOR" | "USER" = "OPERATOR"): Promise<void> {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") {
      return json(201, { ...SESSION, user: { ...SESSION.user, role } });
    }
    if (path === "/v1/health") return json(200, HEALTH);
    if (path === "/v1/admin/merchants") return json(200, { items: [MERCHANT], nextCursor: null });
    if (path === "/v1/admin/indexer/status") {
      return json(200, {
        unresolvedFailures: 2,
        checkpoints: [{ contractId: CONTRACT, lastLedger: 5698164, updatedAt: new Date().toISOString() }],
        recent: [],
      });
    }
    if (path === "/v1/admin/indexer/failures") {
      return json(200, {
        items: [
          {
            id: "fail_1",
            contractId: CONTRACT,
            txHash: "b".repeat(64),
            ledger: 5698165,
            kind: "payment",
            reason: "projection could not match a unique local record",
            attempts: 1,
            createdAt: new Date().toISOString(),
          },
        ],
      });
    }
    return json(404, { code: "NOT_FOUND" });
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Email").fill("operator@wpay.test");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("signs in, shows health and exposes indexer failures to the operator", async ({ page }) => {
  await mockAdmin(page);
  await signIn(page);
  await expect(page.getByText("Platform administration")).toBeVisible();
  await expect(page.getByText("Indexed Store")).toBeVisible();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Indexer", exact: true }).click();
  await expect(page.getByText("Unresolved failures")).toBeVisible();
  await expect(page.getByText("5698164")).toBeVisible();
  await expect(page.getByText(/could not match a unique local record/)).toBeVisible();
});

test("refuses a wallet account without operator role", async ({ page }) => {
  await mockAdmin(page, "USER");
  await signIn(page);
  await expect(page.getByText(/does not have operator access/i)).toBeVisible();
  await expect(page.getByText("Platform administration")).toHaveCount(0);
});

function adminMerchantWith(id: string, name: string, createdAt: string) {
  return { ...MERCHANT, id, name, registryId: `7${id}`, createdAt };
}

function auditEntry(id: string, action: string) {
  return {
    id,
    actorId: "usr_admin",
    actorAddress: WALLET,
    action,
    entity: "Payment",
    entityId: "pay_1",
    metadata: { source: action },
    ip: null,
    createdAt: new Date().toISOString(),
  };
}

test("paginates admin lists and resets audit logs on filter changes without stale data", async ({
  page,
}) => {
  const alpha = adminMerchantWith("mer_alpha", "Alpha Shop", "2026-01-03T00:00:00.000Z");
  const beta = adminMerchantWith("mer_beta", "Beta Shop", "2026-01-02T00:00:00.000Z");
  const gamma = adminMerchantWith("mer_gamma", "Gamma Shop", "2026-01-01T00:00:00.000Z");
  const auditRequests: Array<{ action: string | null; cursor: string | null }> = [];

  await page.route(`${API}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") return json(201, SESSION);
    if (path === "/v1/health") return json(200, HEALTH);
    if (path === "/v1/admin/merchants") {
      const cursor = url.searchParams.get("cursor");
      if (!cursor) return json(200, { items: [alpha, beta], nextCursor: "merchants-2" });
      if (cursor === "merchants-2") return json(200, { items: [beta, gamma], nextCursor: null });
      return json(400, { statusCode: 400, code: "VALIDATION_FAILED", message: "invalid cursor" });
    }
    if (path === "/v1/admin/audit-logs") {
      const action = url.searchParams.get("action");
      const cursor = url.searchParams.get("cursor");
      auditRequests.push({ action, cursor });
      if (action === "slow") {
        await new Promise((resolve) => setTimeout(resolve, 500));
        return json(200, { items: [auditEntry("log_slow", "audit.slow")], nextCursor: null });
      }
      if (action === "fast") {
        return json(200, { items: [auditEntry("log_fast", "audit.fast")], nextCursor: null });
      }
      if (!cursor) {
        return json(200, { items: [auditEntry("log_initial", "audit.initial")], nextCursor: "audit-2" });
      }
      if (cursor === "audit-2") {
        return json(200, { items: [auditEntry("log_page2", "audit.page2")], nextCursor: null });
      }
      return json(400, { statusCode: 400, code: "VALIDATION_FAILED", message: "invalid cursor" });
    }
    if (path === "/v1/admin/indexer/status") {
      return json(200, { unresolvedFailures: 0, checkpoints: [], recent: [] });
    }
    return json(404, { code: "NOT_FOUND" });
  });

  await signIn(page);
  await expect(page.getByText("Platform administration")).toBeVisible();
  await expect(page.getByText("Showing 2 items")).toBeVisible();
  await expect(page.getByText("Alpha Shop")).toBeVisible();

  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("Showing 3 items")).toBeVisible();
  await expect(page.getByText("Gamma Shop")).toBeVisible();
  await expect(page.getByText("Beta Shop")).toHaveCount(1);
  await expect(page.getByText("End of list")).toBeVisible();

  await page.getByRole("tab", { name: "Audit", exact: true }).click();
  await expect(page.getByText("audit.initial", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("audit.page2", { exact: true })).toBeVisible();

  const filter = page.getByPlaceholder("Filter by action");
  await filter.fill("slow");
  await expect
    .poll(() => auditRequests.some((entry) => entry.action === "slow"))
    .toBe(true);
  await filter.fill("fast");
  await expect(page.getByText("audit.fast", { exact: true })).toBeVisible();
  await expect(page.getByText("audit.initial", { exact: true })).toHaveCount(0);
  await expect(page.getByText("audit.page2", { exact: true })).toHaveCount(0);
  await page.waitForTimeout(650);
  await expect(page.getByText("audit.fast", { exact: true })).toBeVisible();
  await expect(page.getByText("audit.slow", { exact: true })).toHaveCount(0);

  const pageTwoRequest = auditRequests.find((entry) => entry.cursor === "audit-2");
  const slowRequest = auditRequests.find((entry) => entry.action === "slow");
  const fastRequest = auditRequests.find((entry) => entry.action === "fast");
  expect(pageTwoRequest?.action).toBeNull();
  expect(slowRequest?.cursor).toBeNull();
  expect(fastRequest?.cursor).toBeNull();
});

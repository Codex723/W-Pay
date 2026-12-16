import { expect, test, type Page } from "@playwright/test";

const API = "http://localhost:4100";
const WALLET = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const CONTRACT = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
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
const AUDIT = {
  id: "audit_lazy",
  actorId: "usr_admin",
  actorAddress: null,
  action: "merchant.approved",
  entity: "merchant",
  entityId: "mer_1",
  metadata: { feeBps: 250 },
  ip: null,
  createdAt: new Date().toISOString(),
};
const TREASURY = {
  feeRevenue: "10000000",
  grossVolume: "20000000",
  refundedVolume: "0",
  paymentCount: 5,
  vaultConfigured: true,
};
const SETTLEMENT = {
  id: "set_lazy",
  token: CONTRACT,
  periodStart: new Date().toISOString(),
  periodEnd: new Date(Date.now() + 86_400_000).toISOString(),
  status: "CLOSED",
  total: "15000000",
};
const INTENT = {
  xdr: "AAAAAgAAAAA8LDSl/jWu0rc/zJ5YARuWkZbUbq0X449WXJtNri270gAAAGQAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABrDUmAAAAAAAAAAAEAAAAAAAAACwAAAAAAAAACAAAAAAAAAAA=",
  networkPassphrase: "Test SDF Network ; September 2015",
  contractId: CONTRACT,
  method: "approve_merchant",
  description: "Approve merchant",
};

async function mockAdmin(page: Page, status = "ACTIVE"): Promise<{ calls: Map<string, number> }> {
  const calls = new Map<string, number>();
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.set(path, (calls.get(path) ?? 0) + 1);
    const method = route.request().method();
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") return json(201, SESSION);
    if (path === "/v1/health") return json(200, HEALTH);
    if (path === "/v1/admin/merchants") {
      return json(200, { items: [{ ...MERCHANT, status }], nextCursor: null });
    }
    if (path === "/v1/admin/audit-logs") return json(200, { items: [AUDIT] });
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
    if (path === "/v1/treasury/overview") return json(200, TREASURY);
    if (path === "/v1/treasury/withdraw-intent" && method === "POST") {
      return json(400, { message: "mock withdrawal failure" });
    }
    if (path === "/v1/settlements") return json(200, { items: [SETTLEMENT], nextCursor: null });
    if (path === `/v1/merchants/${MERCHANT.id}/approve` && method === "POST") {
      return json(201, { transaction: INTENT });
    }
    return json(404, { code: "NOT_FOUND" });
  });
  return { calls };
}

async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Email").fill("operator@wpay.test");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Platform administration")).toBeVisible();
}

const CHUNK_URL = /\/_next\/static\/chunks\/.*\.js(\?.*)?$/;

test("renders every lazily loaded admin tab and preserves panel state and errors", async ({
  page,
}) => {
  const { calls } = await mockAdmin(page);
  await signIn(page);
  await expect(page.getByText("Indexed Store")).toBeVisible();
  expect(calls.get("/v1/admin/audit-logs") ?? 0).toBe(0);

  await page.getByRole("tab", { name: "Audit", exact: true }).click();
  await expect(page.getByText("merchant.approved")).toBeVisible();
  expect(calls.get("/v1/admin/audit-logs") ?? 0).toBeGreaterThan(0);
  const filter = page.getByPlaceholder("Filter by action");
  await filter.fill("merchant.approved");

  await page.getByRole("tab", { name: "Indexer", exact: true }).click();
  await expect(page.getByText("Unresolved failures")).toBeVisible();
  await expect(page.getByText("5698164")).toBeVisible();
  await expect(page.getByText(/could not match a unique local record/)).toBeVisible();

  await page.getByRole("tab", { name: "Treasury", exact: true }).click();
  await expect(page.getByText("Fee revenue", { exact: true })).toBeVisible();
  await expect(page.getByText("configured", { exact: true })).toBeVisible();
  await page.getByLabel("Asset contract").fill("native");
  await page.getByLabel("Destination").fill(WALLET);
  await page.getByLabel("Amount (stroops)").fill("1000000");
  await page.getByRole("button", { name: "Build withdrawal transaction" }).click();
  await expect(page.getByText("mock withdrawal failure")).toBeVisible();

  await page.getByRole("tab", { name: "Settlements", exact: true }).click();
  await expect(page.getByText("Open settlement batch")).toBeVisible();
  await expect(page.getByText("CLOSED", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Audit", exact: true }).click();
  await expect(filter).toHaveValue("merchant.approved");
  await page.getByRole("tab", { name: "Treasury", exact: true }).click();
  await expect(page.getByText("mock withdrawal failure")).toBeVisible();
});

test("shows a loading fallback while a lazy admin panel chunk is delayed", async ({ page }) => {
  await mockAdmin(page);
  await signIn(page);
  await expect(page.getByText("Indexed Store")).toBeVisible();

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = 0;
  await page.route(CHUNK_URL, async (route) => {
    held += 1;
    await gate;
    await route.continue();
  });

  try {
    await page.getByRole("tab", { name: "Treasury", exact: true }).click();
    await expect(page.getByText("Loading treasury…").first()).toBeVisible();
    await expect.poll(() => held).toBeGreaterThan(0);
  } finally {
    release();
  }
  await expect(page.getByText("Fee revenue", { exact: true })).toBeVisible();
});

test("keeps the admin shell usable when a lazy panel fails to load", async ({ page }) => {
  await mockAdmin(page);
  await signIn(page);
  await expect(page.getByText("Indexed Store")).toBeVisible();

  await page.route(CHUNK_URL, (route) => route.abort());
  await page.getByRole("tab", { name: "Settlements", exact: true }).click();
  await expect(page.getByText("Section unavailable")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload page" })).toBeVisible();

  await page.getByRole("tab", { name: "Merchants", exact: true }).click();
  await expect(page.getByText("Indexed Store")).toBeVisible();
});

test("loads the intent signer panel lazily when an action returns a transaction", async ({
  page,
}) => {
  await mockAdmin(page, "PENDING");
  await signIn(page);
  await expect(page.getByText("Indexed Store")).toBeVisible();

  await page.route(CHUNK_URL, (route) => route.abort());
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Merchant approve")).toBeVisible();
  await expect(page.getByText("Section unavailable")).toBeVisible();

  await page.getByRole("tab", { name: "Merchants", exact: true }).click();
  await expect(page.getByText("Indexed Store")).toBeVisible();
});

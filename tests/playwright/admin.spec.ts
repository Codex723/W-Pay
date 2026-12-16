import { expect, test, type Page } from "@playwright/test";
import {
  expectAccessibleTableRegions,
  expectNoHorizontalOverflow,
  expectTouchTarget,
} from "./helpers";

const API = "http://localhost:4100";
const WALLET = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const NOW = new Date().toISOString();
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
  createdAt: NOW,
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
  id: "audit_1",
  actorId: "usr_admin",
  actorAddress: WALLET,
  action: "merchant.approved",
  entity: "Merchant",
  entityId: "mer_admin",
  metadata: { registryId: "7", feeBps: 250 },
  ip: "127.0.0.1",
  createdAt: NOW,
};
const TREASURY = {
  feeRevenue: "625000",
  grossVolume: "25000000",
  refundedVolume: "0",
  paymentCount: 1,
  vaultConfigured: true,
};
const SETTLEMENT = {
  id: "settlement_admin_1",
  token: "native",
  periodStart: NOW,
  periodEnd: new Date(Date.now() + 86_400_000).toISOString(),
  status: "OPEN",
  total: "25000000",
};
const CONTRACT = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
const NATIVE_ASSET = {
  network: "testnet",
  token: "native",
  code: "XLM",
  issuer: null,
  contractId: null,
  type: "native",
  decimals: 7,
  verified: true,
  riskLevel: "low",
  trustlineRequired: false,
  label: "Stellar Lumens",
};
const UNKNOWN_TOKEN = "CUNKNOWNSETTLEMENTTOKEN1234567890ABCDEF";

async function mockAdmin(page: Page, role: "OPERATOR" | "USER" = "OPERATOR"): Promise<void> {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/csrf") return json(200, { csrfToken: SESSION.csrfToken });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") {
      return json(201, { ...SESSION, user: { ...SESSION.user, role } });
    }
    if (path === "/v1/auth/logout") return json(200, { revoked: true });
    if (path === "/v1/health") return json(200, HEALTH);
    if (path === "/v1/admin/merchants") return json(200, { items: [MERCHANT], nextCursor: null });
    if (path === "/v1/assets") {
      return json(200, { network: "testnet", items: [NATIVE_ASSET] });
    }
    if (path === "/v1/treasury/overview") {
      return json(200, {
        feeRevenue: "5000000",
        grossVolume: "10000000",
        refundedVolume: "0",
        paymentCount: 2,
        vaultConfigured: true,
      });
    }
    if (path === "/v1/settlements") {
      return json(200, {
        items: [
          {
            id: "win_1",
            token: "native",
            periodStart: new Date().toISOString(),
            periodEnd: new Date().toISOString(),
            status: "OPEN",
            total: "10000000",
          },
          {
            id: "win_2",
            token: UNKNOWN_TOKEN,
            periodStart: new Date().toISOString(),
            periodEnd: new Date().toISOString(),
            status: "CLOSED",
            total: "1234567",
          },
        ],
        nextCursor: null,
      });
    }
    if (path === "/v1/admin/indexer/status") {
      return json(200, {
        unresolvedFailures: 2,
        checkpoints: [{ contractId: CONTRACT, lastLedger: 5698164, updatedAt: NOW }],
        recent: [],
      });
    }
    if (path === "/v1/admin/indexer/failures") {
      return json(200, {
        items: [
          {
            id: "fail_1",
            contractId: CONTRACT,
            eventIndex: 0,
            txHash: "b".repeat(64),
            ledger: 5698165,
            kind: "payment",
            reason: "projection could not match a unique local record",
            attempts: 1,
            createdAt: NOW,
          },
        ],
      });
    }
    if (path === "/v1/treasury/overview") return json(200, TREASURY);
    if (path === "/v1/settlements") return json(200, { items: [SETTLEMENT], nextCursor: null });
    return json(404, { code: "NOT_FOUND", message: "not mocked" });
  });
}

async function signIn(page: Page, role: "OPERATOR" | "USER" = "OPERATOR"): Promise<void> {
  await page.goto("/");
  await expectNoHorizontalOverflow(page, "admin login");
  await expectTouchTarget(page.getByLabel("Email"), "Email input");
  await expectTouchTarget(page.getByLabel("Password"), "Password input");
  await expectTouchTarget(page.getByRole("button", { name: "Sign in", exact: true }), "Sign in button");
  await expectTouchTarget(
    page.getByRole("button", { name: "Sign in with admin wallet" }),
    "Admin wallet sign in button",
  );
  await page.getByLabel("Email").fill(role === "USER" ? "user@wpay.test" : "operator@wpay.test");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("signs in, shows health and exposes indexer failures to the operator", async ({ page }) => {
  await mockAdmin(page);
  await signIn(page);
  await expect(page.getByText("Platform administration")).toBeVisible();
  await expect(page.getByText("Indexed Store")).toBeVisible();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page, "admin merchants");
  await expectAccessibleTableRegions(page);
  await expectTouchTarget(page.getByRole("button", { name: "Pause all" }), "Pause all button");
  await expectTouchTarget(page.getByRole("button", { name: "Unpause" }), "Unpause button");
  await expectTouchTarget(page.getByRole("button", { name: "Sign out" }), "Sign out button");

  const indexerTab = page.getByRole("tab", { name: "Indexer", exact: true });
  await expectTouchTarget(indexerTab, "Indexer tab");
  await indexerTab.click();
  await expect(page.getByText("Unresolved failures")).toBeVisible();
  await expect(page.getByText("5698164")).toBeVisible();
  await expect(page.getByText(/could not match a unique local record/)).toBeVisible();
  await expectNoHorizontalOverflow(page, "admin indexer");
  await expectAccessibleTableRegions(page);
  await expectTouchTarget(
    page.getByRole("button", { name: "Mark resolved" }),
    "Mark resolved button",
  );
});

test("refuses a wallet account without operator role", async ({ page }) => {
  await mockAdmin(page, "USER");
  await signIn(page, "USER");
  await expect(page.getByText(/does not have operator access/i)).toBeVisible();
  await expect(page.getByText("Platform administration")).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "admin refused login");
});

test("navigates every operator section and keeps forms usable on a narrow viewport", async ({ page }) => {
  await mockAdmin(page);
  await signIn(page);

  for (const section of ["Audit", "Indexer", "Treasury", "Settlements", "Merchants"]) {
    const tab = page.getByRole("tab", { name: section, exact: true });
    await expectTouchTarget(tab, `${section} tab`);
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expectNoHorizontalOverflow(page, `admin ${section} section`);
  }

  await page.getByRole("tab", { name: "Audit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(page.getByText("merchant.approved")).toBeVisible();
  await expectTouchTarget(page.getByPlaceholder("Filter by action"), "Audit filter input");
  await expectTouchTarget(page.getByRole("button", { name: "Refresh" }), "Audit refresh button");
  await expectNoHorizontalOverflow(page, "admin audit");
  await expectAccessibleTableRegions(page);

  await page.getByRole("tab", { name: "Indexer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Indexer status" })).toBeVisible();
  await expectTouchTarget(page.getByRole("button", { name: "Refresh" }), "Indexer refresh button");
  await expectNoHorizontalOverflow(page, "admin indexer");
  await expectAccessibleTableRegions(page);

  await page.getByRole("tab", { name: "Treasury", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Withdraw fees" })).toBeVisible();
  await expectTouchTarget(page.getByLabel("Asset contract"), "Treasury asset input");
  await expectTouchTarget(page.getByLabel("Destination"), "Treasury destination input");
  await expectTouchTarget(page.getByLabel("Amount (stroops)"), "Treasury amount input");
  await expectTouchTarget(
    page.getByRole("button", { name: "Build withdrawal transaction" }),
    "Build withdrawal transaction button",
  );
  await expectNoHorizontalOverflow(page, "admin treasury");

  await page.getByRole("tab", { name: "Settlements", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Open settlement batch" })).toBeVisible();
  await expectTouchTarget(page.getByLabel("Period start"), "Settlement period start input");
  await expectTouchTarget(page.getByLabel("Period end"), "Settlement period end input");
  await expectTouchTarget(page.getByLabel("Entries"), "Settlement entries textarea");
  await expectTouchTarget(page.getByRole("button", { name: "Create batch" }), "Create batch button");
  await expectNoHorizontalOverflow(page, "admin settlements");
  await expectAccessibleTableRegions(page);
});

test("discloses mixed-asset treasury totals and settlement asset identities", async ({ page }) => {
  await mockAdmin(page);
  await signIn(page);
  await expect(page.getByText("Platform administration")).toBeVisible();

  await page.getByRole("tab", { name: "Treasury", exact: true }).click();
  await expect(page.getByText(/not a single-asset balance/i)).toBeVisible();
  await expect(page.getByText("0.5", { exact: true })).toBeVisible();
  await expect(page.getByText("1", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Settlements", exact: true }).click();
  await expect(page.getByText("XLM", { exact: true })).toBeVisible();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();
  await expect(page.getByText("Unverified asset", { exact: true })).toBeVisible();
  await expect(page.getByText("0.1234567", { exact: true })).toBeVisible();
});

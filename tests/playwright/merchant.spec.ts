import { expect, test, type Page } from "@playwright/test";

const API = "http://localhost:4100";
const WALLET = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const MERCHANT_ID = "mer_playwright";
const SESSION = {
  accessToken: "playwright-access-token",
  expiresIn: 900,
  refreshExpiresIn: 604_800,
  csrfToken: "playwright-csrf",
  user: {
    id: "usr_merchant",
    email: "merchant@wpay.test",
    role: "MERCHANT",
    stellarAddress: WALLET,
    displayName: null,
  },
};
const MERCHANT = {
  id: MERCHANT_ID,
  registryId: "12",
  name: "Playwright Store",
  ownerAddress: WALLET,
  settlementAddress: WALLET,
  feeBps: 250,
  status: "ACTIVE",
  website: null,
  description: null,
  createdAt: new Date().toISOString(),
};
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
const USDC_TOKEN = "CUSDCASSETCONTRACTADDRESS1234567890ABCDEF";
const USDC_ASSET = {
  network: "testnet",
  token: USDC_TOKEN,
  code: "USDC",
  issuer: WALLET,
  contractId: USDC_TOKEN,
  type: "credit_alphanum4",
  decimals: 2,
  verified: true,
  riskLevel: "low",
  trustlineRequired: true,
  label: "USD Coin",
};
const UNKNOWN_TOKEN = "CUNKNOWNCONTRACTADDRESS1234567890ABCDEFGH";
const PAYMENT = {
  id: "pay_playwright",
  merchantId: MERCHANT_ID,
  payerAddress: WALLET,
  token: "native",
  amount: "25000000",
  fee: "625000",
  net: "24375000",
  refunded: "0",
  status: "SETTLED",
  memo: "playwright",
  txHash: "a".repeat(64),
  contractPaymentId: "1",
  createdAt: new Date().toISOString(),
  settledAt: new Date().toISOString(),
};

async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Email").fill("merchant@wpay.test");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Merchant operations")).toBeVisible();
}

test("signs in and shows only API-backed merchant data", async ({ page }) => {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") return json(201, SESSION);
    if (path === "/v1/auth/me") return json(200, SESSION.user);
    if (path === "/v1/assets") {
      return json(200, { network: "testnet", items: [NATIVE_ASSET] });
    }
    if (path === "/v1/merchants") return json(200, { items: [MERCHANT], nextCursor: null });
    if (path === "/v1/analytics/overview") {
      return json(200, {
        merchantId: MERCHANT_ID,
        grossVolume: "25000000",
        feesPaid: "625000",
        refundedVolume: "0",
        paymentCount: 1,
        settledCount: 1,
        refundCount: 0,
        pendingRefunds: 0,
        averagePayment: "25000000",
        daily: [],
      });
    }
    if (path === "/v1/payments") return json(200, { items: [PAYMENT], nextCursor: null });
    return json(404, { code: "NOT_FOUND" });
  });

  await signIn(page);
  await expect(page.getByText("ACTIVE", { exact: true })).toBeVisible();
  await expect(page.getByText("250 bps fee")).toBeVisible();
  await expect(page.getByText("registry #12")).toBeVisible();
  await expect(page.getByText("Gross volume (30d)")).toBeVisible();
  await expect(page.getByText("2.5", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/not a single-asset balance/i)).toBeVisible();

  await page.getByRole("tab", { name: "Payments", exact: true }).click();
  await expect(page.getByText("0.0625", { exact: true })).toBeVisible();
  await expect(page.getByText("SETTLED", { exact: true })).toBeVisible();
  await expect(page.getByText("XLM", { exact: true })).toBeVisible();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();
});

test("formats asset decimals and warns about unverified tokens", async ({ page }) => {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") return json(201, SESSION);
    if (path === "/v1/auth/me") return json(200, SESSION.user);
    if (path === "/v1/assets") {
      return json(200, { network: "testnet", items: [NATIVE_ASSET, USDC_ASSET] });
    }
    if (path === "/v1/merchants") return json(200, { items: [MERCHANT], nextCursor: null });
    if (path === "/v1/analytics/overview") {
      return json(200, {
        merchantId: MERCHANT_ID,
        grossVolume: "12345",
        feesPaid: "308",
        refundedVolume: "0",
        paymentCount: 2,
        settledCount: 2,
        refundCount: 0,
        pendingRefunds: 0,
        averagePayment: "6000",
        daily: [],
      });
    }
    if (path === "/v1/payments") {
      return json(200, {
        items: [
          {
            ...PAYMENT,
            id: "pay_usdc",
            token: USDC_TOKEN,
            amount: "12345",
            fee: "308",
            net: "12037",
          },
          {
            ...PAYMENT,
            id: "pay_unknown",
            token: UNKNOWN_TOKEN,
            amount: "10000000",
            fee: "250000",
            net: "9750000",
          },
        ],
        nextCursor: null,
      });
    }
    return json(404, { code: "NOT_FOUND" });
  });

  await signIn(page);
  await page.getByRole("tab", { name: "Payments", exact: true }).click();
  await expect(page.getByText("USDC", { exact: true })).toBeVisible();
  await expect(page.getByText("123.45", { exact: true })).toBeVisible();
  await expect(page.getByText("Unverified asset", { exact: true })).toBeVisible();
  await expect(page.getByText(/CUNKNOWN…/)).toBeVisible();
  await expect(page.getByText("FAKE", { exact: true })).toHaveCount(0);
});

test("keeps payment rows renderable when asset metadata fails to load", async ({ page }) => {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") return json(201, SESSION);
    if (path === "/v1/auth/me") return json(200, SESSION.user);
    if (path === "/v1/assets") return json(503, { message: "asset registry unavailable" });
    if (path === "/v1/merchants") return json(200, { items: [MERCHANT], nextCursor: null });
    if (path === "/v1/analytics/overview") {
      return json(200, {
        merchantId: MERCHANT_ID,
        grossVolume: "25000000",
        feesPaid: "625000",
        refundedVolume: "0",
        paymentCount: 1,
        settledCount: 1,
        refundCount: 0,
        pendingRefunds: 0,
        averagePayment: "25000000",
        daily: [],
      });
    }
    if (path === "/v1/payments") return json(200, { items: [PAYMENT], nextCursor: null });
    return json(404, { code: "NOT_FOUND" });
  });

  await signIn(page);
  await expect(page.getByText(/Asset metadata could not be loaded/i)).toBeVisible();
  await page.getByRole("tab", { name: "Payments", exact: true }).click();
  await expect(page.getByText("2.5", { exact: true })).toBeVisible();
  await expect(page.getByText("Unverified asset", { exact: true })).toBeVisible();
  await expect(page.getByText(/registry unavailable/i).last()).toBeVisible();
  await expect(page.getByText("SETTLED", { exact: true })).toBeVisible();
});

test("explains a rejected sign-in instead of rendering an empty dashboard", async ({ page }) => {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") return json(401, { message: "invalid credentials" });
    return json(404, { code: "NOT_FOUND" });
  });

  await page.goto("/");
  await page.getByLabel("Email").fill("merchant@wpay.test");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText(/invalid credentials/i)).toBeVisible();
  await expect(page.getByText("Merchant operations")).toHaveCount(0);
});

function paymentWith(id: string, amount: string) {
  return {
    ...PAYMENT,
    id,
    amount,
    fee: "0",
    net: amount,
    memo: id,
  };
}

test("loads additional pages, retries failures, de-duplicates and resets on tab switch", async ({
  page,
}) => {
  const first = paymentWith("pay_page_1", "123400000");
  const second = paymentWith("pay_page_2", "234500000");
  const third = paymentWith("pay_page_3", "345600000");
  let secondPageAttempts = 0;
  const paymentRequests: Array<string | null> = [];

  await page.route(`${API}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/v1/auth/refresh") return json(401, { code: "UNAUTHENTICATED" });
    if (path === "/v1/auth/login") return json(201, SESSION);
    if (path === "/v1/auth/me") return json(200, SESSION.user);
    if (path === "/v1/merchants") return json(200, { items: [MERCHANT], nextCursor: null });
    if (path === "/v1/analytics/overview") {
      return json(200, {
        merchantId: MERCHANT_ID,
        grossVolume: "0",
        feesPaid: "0",
        refundedVolume: "0",
        paymentCount: 0,
        settledCount: 0,
        refundCount: 0,
        pendingRefunds: 0,
        averagePayment: "0",
        daily: [],
      });
    }
    if (path === "/v1/payments") {
      const cursor = url.searchParams.get("cursor");
      paymentRequests.push(cursor);
      if (!cursor) return json(200, { items: [first, second], nextCursor: "page-2" });
      if (cursor === "page-2") {
        secondPageAttempts += 1;
        if (secondPageAttempts === 1) {
          return json(400, {
            statusCode: 400,
            code: "PAGINATION_FAILED",
            message: "could not load next page",
          });
        }
        return json(200, { items: [second, third], nextCursor: null });
      }
      return json(400, { statusCode: 400, code: "VALIDATION_FAILED", message: "invalid cursor" });
    }
    if (path === "/v1/invoices") return json(200, { items: [], nextCursor: null });
    return json(404, { code: "NOT_FOUND" });
  });

  await signIn(page);
  await page.getByRole("tab", { name: "Payments", exact: true }).click();
  await expect(page.getByText("Showing 2 items")).toBeVisible();
  await expect(page.getByText("12.34", { exact: true })).toBeVisible();
  await expect(page.getByText("23.45", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByText("could not load next page")).toBeVisible();
  await expect(page.getByText("Showing 2 items")).toBeVisible();

  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Showing 3 items")).toBeVisible();
  await expect(page.getByText("34.56", { exact: true })).toBeVisible();
  await expect(page.getByText("23.45", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await expect(page.getByText("End of list")).toBeVisible();
  expect(secondPageAttempts).toBe(2);

  await page.getByRole("tab", { name: "Invoices", exact: true }).click();
  await expect(page.getByText("No invoices yet")).toBeVisible();
  await page.getByRole("tab", { name: "Payments", exact: true }).click();
  await expect(page.getByText("Showing 2 items")).toBeVisible();
  await expect(page.getByText("34.56", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Load more" })).toBeVisible();
  expect(paymentRequests.filter((cursor) => cursor === null).length).toBeGreaterThanOrEqual(2);
});

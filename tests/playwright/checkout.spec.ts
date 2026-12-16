import { expect, test, type Page } from "@playwright/test";

const API = "http://localhost:4100";
const INVOICE_NUMBER = "INV-PLAYWRIGHT-1";
const PENDING_KEY = `wpay.checkout.pending.${INVOICE_NUMBER}`;
const WALLET = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const TX_HASH = "a".repeat(64);
const INTENT_XDR =
  "AAAAAgAAAAA8LDSl/jWu0rc/zJ5YARuWkZbUbq0X449WXJtNri270gAAAGQAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABrDUmAAAAAAAAAAAEAAAAAAAAACwAAAAAAAAACAAAAAAAAAAA=";

const openInvoice = {
  id: "inv_playwright",
  number: INVOICE_NUMBER,
  merchantId: "mer_playwright",
  merchantName: "Playwright Merchant",
  merchantWebsite: null,
  merchantDescription: null,
  feeBps: 250,
  fee: "250000",
  net: "9750000",
  token: "native",
  asset: {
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
  },
  amount: "10000000",
  memo: "playwright",
  status: "OPEN",
  dueAt: new Date(Date.now() + 86_400_000).toISOString(),
  paidAt: null,
  paymentId: null,
  contractInvoiceId: null,
  contractPaymentId: null,
  txHash: null,
  customerEmail: null,
  createdAt: new Date().toISOString(),
};

async function mockApi(
  page: Page,
  submitStatus: "SUCCESS" | "FAILED" = "SUCCESS",
  invoice: Record<string, unknown> = openInvoice,
) {
  let submissions = 0;
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(invoice) }),
  );
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/intent`, (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(intentBody()),
    }),
  );
  await page.route(`${API}/v1/transactions/submit`, async (route) => {
    submissions += 1;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ hash: TX_HASH, status: submitStatus, ledger: 123 }),
    });
  });
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/confirm`, (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ ...invoice, status: "PAID", paidAt: new Date().toISOString(), txHash: TX_HASH }),
    }),
  );
  return { submissions: () => submissions };
}

test("reports a missing wallet instead of pretending to pay", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await expect(page.getByRole("button", { name: "Pay invoice" })).toBeVisible();
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByText(/No Stellar wallet detected/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay invoice" })).toBeDisabled();
});

test("shows merchant details and the fee split before paying", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await expect(page.getByText("Playwright Merchant")).toBeVisible();
  await expect(page.getByText("XLM", { exact: true })).toBeVisible();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();
  await expect(page.getByText(/Platform fee \(2\.50%\)/)).toBeVisible();
  await expect(page.getByText("Merchant receives")).toBeVisible();
  await expect(page.getByText("0.975")).toBeVisible();
});

test("shows asset decimals and an explicit warning for unknown tokens", async ({ page }) => {
  const contract = "CUNKNOWNCHECKOUTTOKEN1234567890ABCDEF";
  await mockApi(page, "SUCCESS", {
    ...openInvoice,
    token: contract,
    amount: "1234567",
    fee: "30864",
    net: "1203703",
    asset: {
      network: "testnet",
      token: contract,
      code: null,
      issuer: null,
      contractId: contract,
      type: null,
      decimals: 7,
      verified: false,
      riskLevel: "high",
      trustlineRequired: true,
      label: "Unverified asset",
    },
  });
  await page.goto("/");
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await expect(page.getByText("Unverified asset", { exact: true })).toBeVisible();
  await expect(page.getByText("0.1234567", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("XLM", { exact: true })).toHaveCount(0);
});

test("connects, signs, submits once and shows the confirmed transaction", async ({ page }) => {
  const requests = await mockApi(page);
  await page.addInitScript(({ address }) => {
    (window as unknown as { freighter: unknown }).freighter = {
      getAddress: async () => ({ address }),
      signTransaction: async (xdr: string) => ({ signedTxXdr: xdr }),
    };
  }, { address: WALLET });

  await page.goto("/");
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByText(new RegExp(WALLET.slice(0, 8)))).toBeVisible();

  const pay = page.getByRole("button", { name: "Pay invoice" });
  await expect(pay).toBeEnabled();
  await pay.click();
  await expect(page.getByText(`Payment confirmed on chain: ${TX_HASH}`)).toBeVisible();
  await expect(page.getByText("PAID", { exact: true })).toBeVisible();
  await expect(page.getByText("Payment receipt")).toBeVisible();
  await expect(page.getByRole("link", { name: /Stellar Expert/ })).toHaveAttribute(
    "href",
    `https://stellar.expert/explorer/testnet/tx/${TX_HASH}`,
  );
  expect(requests.submissions()).toBe(1);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("surfaces a failed network submission and does not mark the invoice paid", async ({ page }) => {
  const requests = await mockApi(page, "FAILED");
  await page.addInitScript(({ address }) => {
    (window as unknown as { freighter: unknown }).freighter = {
      getAddress: async () => ({ address }),
      signTransaction: async (xdr: string) => ({ signedTxXdr: xdr }),
    };
  }, { address: WALLET });

  await page.goto("/");
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Pay invoice" }).click();
  await expect(page.getByText(/transaction failed/i)).toBeVisible();
  await expect(page.getByText("PAID", { exact: true })).toHaveCount(0);
  expect(requests.submissions()).toBe(1);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("preserves an ambiguous submission hash and retries confirmation without re-signing", async ({ page }) => {
  let intents = 0;
  let submissions = 0;
  let confirmations = 0;
  let allowConfirm = false;
  let confirmedHash = "";
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(openInvoice),
    }),
  );
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/intent`, (route) => {
    intents += 1;
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(intentBody()),
    });
  });
  await page.route(`${API}/v1/transactions/submit`, (route) => {
    submissions += 1;
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        statusCode: 503,
        code: "SERVICE_UNAVAILABLE",
        message: "upstream unavailable",
      }),
    });
  });
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/confirm`, (route) => {
    if (!allowConfirm) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          statusCode: 503,
          code: "SERVICE_UNAVAILABLE",
          message: "not ready",
        }),
      });
    }
    confirmations += 1;
    const body = route.request().postDataJSON() as { txHash: string };
    confirmedHash = body.txHash;
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(paidInvoice(body.txHash)),
    });
  });
  await installWallet(page);

  await page.goto("/");
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Pay invoice" }).click();

  await expect(page.getByText(/submission status is unknown/i)).toBeVisible();
  await expect(page.getByText(/Confirming payment on chain\./)).toBeVisible();
  const stored = await page.evaluate((key) => window.localStorage.getItem(key), PENDING_KEY);
  expect(stored).not.toBeNull();
  const pending = JSON.parse(stored!) as {
    invoiceNumber: string;
    txHash: string;
    submittedAt: number;
  };
  expect(pending.invoiceNumber).toBe(INVOICE_NUMBER);
  expect(pending.txHash).toMatch(/^[0-9a-f]{64}$/);
  expect(pending.submittedAt).toBeLessThanOrEqual(Date.now());
  await expect(page.getByText(pending.txHash, { exact: true })).toBeVisible();
  expect(intents).toBe(1);
  expect(submissions).toBe(1);
  expect(await signCalls(page)).toBe(1);

  allowConfirm = true;
  await page.getByRole("button", { name: "Retry confirmation" }).click();
  await expect(page.getByText(`Payment confirmed on chain: ${pending.txHash}`)).toBeVisible();
  await expect(page.getByText("PAID", { exact: true })).toBeVisible();
  expect(confirmedHash).toBe(pending.txHash);
  expect(confirmations).toBeGreaterThanOrEqual(1);
  expect(intents).toBe(1);
  expect(submissions).toBe(1);
  expect(await signCalls(page)).toBe(1);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("restores a pending confirmation after reload and confirms without a wallet", async ({ page }) => {
  let intents = 0;
  let submissions = 0;
  let confirmations = 0;
  let allowConfirm = false;
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(openInvoice),
    }),
  );
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/intent`, (route) => {
    intents += 1;
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(intentBody()),
    });
  });
  await page.route(`${API}/v1/transactions/submit`, (route) => {
    submissions += 1;
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ hash: TX_HASH, status: "PENDING", ledger: 123 }),
    });
  });
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/confirm`, (route) => {
    if (!allowConfirm) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          statusCode: 503,
          code: "SERVICE_UNAVAILABLE",
          message: "not ready",
        }),
      });
    }
    confirmations += 1;
    const body = route.request().postDataJSON() as { txHash: string };
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(paidInvoice(body.txHash)),
    });
  });
  await installWallet(page);

  await page.goto(`/?invoice=${INVOICE_NUMBER}`);
  await expect(page.getByRole("button", { name: "Pay invoice" })).toBeVisible();
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Pay invoice" }).click();

  await expect(page.getByText(/transaction is pending/i)).toBeVisible();
  await expect(page.getByText(/Confirming payment on chain\./)).toBeVisible();
  expect(await page.evaluate((key) => window.localStorage.getItem(key), PENDING_KEY)).toContain(
    TX_HASH,
  );
  expect(intents).toBe(1);
  expect(submissions).toBe(1);
  expect(await signCalls(page)).toBe(1);

  await page.reload();
  await expect(page.getByText(/Confirming payment on chain\./)).toBeVisible();
  await expect(page.getByText(TX_HASH, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay invoice" })).toBeDisabled();
  expect(await signCalls(page)).toBe(0);

  allowConfirm = true;
  await expect(page.getByText(`Payment confirmed on chain: ${TX_HASH}`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("PAID", { exact: true })).toBeVisible();
  expect(confirmations).toBeGreaterThanOrEqual(1);
  expect(intents).toBe(1);
  expect(submissions).toBe(1);
  expect(await signCalls(page)).toBe(0);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("polls an open invoice and updates to paid without manual refresh", async ({ page }) => {
  let publicRequests = 0;
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}`, (route) => {
    publicRequests += 1;
    const body = publicRequests === 1 ? openInvoice : paidInvoice(TX_HASH);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });

  await page.goto("/");
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await expect(page.getByRole("button", { name: "Pay invoice" })).toBeVisible();
  await expect(page.getByText(`Payment confirmed on chain: ${TX_HASH}`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("PAID", { exact: true })).toBeVisible();
  await expect(page.getByText("Payment receipt")).toBeVisible();
  expect(publicRequests).toBeGreaterThanOrEqual(2);
});

test("serves a separate landing page without replacing checkout", async ({ page }) => {
  await page.goto("/landing");
  await expect(
    page.getByRole("heading", { name: /Accept wallet payments without giving up custody/i }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open checkout" })).toHaveAttribute("href", "/");
  await expect(page.getByText(/deployed on Stellar Testnet/i)).toBeVisible();
});

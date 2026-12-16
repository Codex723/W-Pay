import { expect, test, type Page } from "@playwright/test";
import {
  expectNoHorizontalOverflow,
  expectTouchTarget,
  installMockWallet,
} from "./helpers";

const API = "http://localhost:4100";
const INVOICE_NUMBER = "INV-PLAYWRIGHT-1";
const WALLET = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const TX_HASH = "a".repeat(64);

const ASSET = {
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

const openInvoice = {
  id: "inv_playwright",
  number: INVOICE_NUMBER,
  merchantId: "mer_playwright",
  merchantName: "Playwright Merchant",
  merchantWebsite: "https://merchant.example/pay",
  merchantDescription: "Playwright merchant storefront",
  feeBps: 250,
  fee: "250000",
  net: "9750000",
  token: "native",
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
  asset: ASSET,
  paymentLinkId: null,
};

const linkInvoice = {
  ...openInvoice,
  id: "inv_link_playwright",
  number: "INV-LINK-1",
  amount: "5000000",
  fee: "125000",
  net: "4875000",
  memo: "Coffee subscription",
  paymentLinkId: "link_playwright",
};

const publicLink = {
  id: "link_playwright",
  merchantId: "mer_playwright",
  slug: "coffee-club",
  token: "native",
  amount: "5000000",
  memo: null,
  description: "Coffee subscription",
  active: true,
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  maxUses: 5,
  uses: 1,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  merchantName: "Playwright Merchant",
  merchantWebsite: "https://merchant.example/pay",
  merchantDescription: "Playwright merchant storefront",
  asset: ASSET,
  redeemable: true,
};

async function mockApi(
  page: Page,
  options: { submitStatuses?: Array<"SUCCESS" | "FAILED"> } = {},
) {
  const statuses = options.submitStatuses ?? ["SUCCESS"];
  let submissions = 0;
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(openInvoice) }),
  );
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/intent`, (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        xdr: "AAAAAgAAAAA8LDSl/jWu0rc/zJ5YARuWkZbUbq0X449WXJtNri270gAAAGQAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABrDUmAAAAAAAAAAAEAAAAAAAAACwAAAAAAAAACAAAAAAAAAAA=",
        networkPassphrase: "Test SDF Network ; September 2015",
        contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
        method: "create_payment",
        description: "Pay merchant through PaymentRouter",
      }),
    }),
  );
  await page.route(`${API}/v1/transactions/submit`, async (route) => {
    submissions += 1;
    const status = statuses[Math.min(submissions - 1, statuses.length - 1)];
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ hash: TX_HASH, status, ledger: 123 }),
    });
  });
  await page.route(`${API}/v1/invoices/public/${INVOICE_NUMBER}/confirm`, (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ ...openInvoice, status: "PAID", paidAt: new Date().toISOString(), txHash: TX_HASH }),
    }),
  );
  return { submissions: () => submissions };
}

async function mockPaymentLink(page: Page): Promise<void> {
  await page.route(`${API}/v1/payment-links/public/coffee-club`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(publicLink),
    }),
  );
  await page.route(`${API}/v1/payment-links/public/coffee-club/redeem`, (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(linkInvoice),
    }),
  );
}

async function expectCheckoutFormUsable(page: Page): Promise<void> {
  await expectNoHorizontalOverflow(page, "checkout lookup");
  await expectTouchTarget(page.getByLabel("Invoice number"), "Invoice number input");
  await expectTouchTarget(page.getByRole("button", { name: "Find invoice" }), "Find invoice button");
}

async function lookupInvoice(page: Page): Promise<void> {
  await expectCheckoutFormUsable(page);
  await page.getByLabel("Invoice number").fill(INVOICE_NUMBER);
  await page.getByRole("button", { name: "Find invoice" }).click();
  await expect(page.getByRole("button", { name: "Pay invoice" })).toBeVisible();
  await expectNoHorizontalOverflow(page, "checkout invoice view");
}

test("reports a missing wallet instead of pretending to pay", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await lookupInvoice(page);
  await expectTouchTarget(page.getByRole("button", { name: "Connect wallet" }), "Connect wallet button");
  await expectTouchTarget(page.getByRole("button", { name: "Pay invoice" }), "Pay invoice button");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByText(/No Stellar wallet detected/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay invoice" })).toBeDisabled();
});

test("shows merchant details and the fee split before paying", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await lookupInvoice(page);
  await expect(page.getByText("Playwright Merchant", { exact: true })).toBeVisible();
  await expect(page.getByText(/Platform fee \(2\.50%\)/)).toBeVisible();
  await expect(page.getByText("Merchant receives")).toBeVisible();
  await expect(page.getByText("0.975")).toBeVisible();
  await expectTouchTarget(page.getByRole("button", { name: "Connect wallet" }), "Connect wallet button");
  await expectTouchTarget(page.getByRole("button", { name: "Pay invoice" }), "Pay invoice button");
});

test("renders the invoice sharing QR code", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await lookupInvoice(page);
  const qr = page.locator(".checkout-qr svg");
  await expect(qr).toBeVisible();
  await expect(qr.locator("title")).toContainText("QR code for this invoice checkout URL");
  await expect(page.getByText(`Scan to open invoice ${INVOICE_NUMBER} on a phone.`)).toBeVisible();
  const box = await qr.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(100);
  const viewport = page.viewportSize();
  expect(box!.x + box!.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  await expectNoHorizontalOverflow(page, "checkout QR view");
});

test("connects, signs, submits once and shows the confirmed transaction", async ({ page }) => {
  const requests = await mockApi(page);
  await installMockWallet(page, WALLET);

  await page.goto("/");
  await lookupInvoice(page);
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByText(new RegExp(WALLET.slice(0, 8)))).toBeVisible();
  await expectTouchTarget(page.getByRole("button", { name: "Disconnect" }), "Disconnect button");

  const pay = page.getByRole("button", { name: "Pay invoice" });
  await expect(pay).toBeEnabled();
  await expectTouchTarget(pay, "Pay invoice button");
  await pay.click();
  await expect(page.getByText(`Payment confirmed on chain: ${TX_HASH}`)).toBeVisible();
  await expect(page.getByText("PAID", { exact: true })).toBeVisible();
  await expect(page.getByText("Payment receipt")).toBeVisible();
  await expect(page.getByRole("link", { name: /Stellar Expert/ })).toHaveAttribute(
    "href",
    `https://stellar.expert/explorer/testnet/tx/${TX_HASH}`,
  );
  await expectTouchTarget(
    page.getByRole("link", { name: /Stellar Expert/ }),
    "Stellar Expert receipt link",
  );
  await expectNoHorizontalOverflow(page, "checkout receipt");
  expect(requests.submissions()).toBe(1);
});

test("surfaces a failed network submission and does not mark the invoice paid", async ({ page }) => {
  const requests = await mockApi(page, { submitStatuses: ["FAILED"] });
  await installMockWallet(page, WALLET);

  await page.goto("/");
  await lookupInvoice(page);
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Pay invoice" }).click();
  await expect(page.getByText(/transaction failed/i)).toBeVisible();
  await expect(page.getByText("PAID", { exact: true })).toHaveCount(0);
  await expectTouchTarget(page.getByRole("button", { name: "Retry payment" }), "Retry payment button");
  await expectNoHorizontalOverflow(page, "checkout error view");
  expect(requests.submissions()).toBe(1);
});

test("retries after a failed submission and then confirms the payment", async ({ page }) => {
  const requests = await mockApi(page, { submitStatuses: ["FAILED", "SUCCESS"] });
  await installMockWallet(page, WALLET);

  await page.goto("/");
  await lookupInvoice(page);
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Pay invoice" }).click();
  await expect(page.getByText(/transaction failed/i)).toBeVisible();
  const retry = page.getByRole("button", { name: "Retry payment" });
  await expectTouchTarget(retry, "Retry payment button");
  await retry.click();
  await expect(page.getByText(`Payment confirmed on chain: ${TX_HASH}`)).toBeVisible();
  await expect(page.getByText("PAID", { exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page, "checkout retried receipt");
  expect(requests.submissions()).toBe(2);
});

test("redeems a payment link into a payable invoice", async ({ page }) => {
  await mockPaymentLink(page);
  await page.goto("/?link=coffee-club");
  await expect(page.getByText("Playwright Merchant", { exact: true })).toBeVisible();
  await expect(page.getByText("Coffee subscription")).toBeVisible();
  await expect(page.getByText("4 / 5")).toBeVisible();
  await expectNoHorizontalOverflow(page, "payment link view");
  const continueButton = page.getByRole("button", { name: "Continue to payment" });
  await expectTouchTarget(continueButton, "Continue to payment button");
  await continueButton.click();
  await expect(page.getByLabel("Invoice number")).toHaveValue("INV-LINK-1");
  await expect(page.getByText("Payment link")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe("?invoice=INV-LINK-1");
  await expectNoHorizontalOverflow(page, "redeemed invoice view");
});

test("serves a separate landing page without replacing checkout", async ({ page }) => {
  await page.goto("/landing");
  await expect(
    page.getByRole("heading", { name: /Accept wallet payments without giving up custody/i }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open checkout" })).toHaveAttribute("href", "/");
  await expect(page.getByText(/deployed on Stellar Testnet/i)).toBeVisible();
  await expectTouchTarget(page.getByRole("link", { name: "Open checkout" }), "Open checkout CTA");
  await expectNoHorizontalOverflow(page, "landing page");
});

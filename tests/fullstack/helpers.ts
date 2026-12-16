import { createRequire } from "node:module";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

export const API_URL = process.env.WPAY_E2E_API_URL ?? "http://localhost:4100";
export const CHECKOUT_URL = process.env.WPAY_E2E_CHECKOUT_URL ?? "http://localhost:3100";
export const MERCHANT_URL = process.env.WPAY_E2E_MERCHANT_URL ?? "http://localhost:3101";
export const ADMIN_URL = process.env.WPAY_E2E_ADMIN_URL ?? "http://localhost:3102";
export const STUB_RPC_URL = process.env.WPAY_E2E_STUB_RPC_URL ?? "http://127.0.0.1:4200";

export const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgresql://wpay:wpay@localhost:5432/wpay?schema=public";
export const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";

export const TEST_PASSWORD = "correct-horse-battery";

const apiRequire = createRequire(path.join(process.cwd(), "apps/api/package.json"));
const sdk = apiRequire("@stellar/stellar-sdk") as {
  Keypair: {
    fromRawEd25519Seed: (seed: Buffer) => { publicKey: () => string; sign: (data: Buffer) => Buffer };
  };
  Networks: { TESTNET: string };
  TransactionBuilder: {
    fromXDR: (xdr: string, networkPassphrase: string) => {
      sign: (keypair: unknown) => void;
      toXDR: () => string;
    };
  };
};
const localRequire = createRequire(path.join(process.cwd(), "tests/fullstack/constants.cjs"));
const constants = localRequire("./constants.cjs") as {
  PAYMENT_ROUTER_ID: string;
  MERCHANT_REGISTRY_ID: string;
  ASSET_CONTRACT_ID: string;
  SECONDARY_CONTRACT_ID: string;
};

export const PAYMENT_ROUTER_ID = constants.PAYMENT_ROUTER_ID;
export const MERCHANT_REGISTRY_ID = constants.MERCHANT_REGISTRY_ID;
export const ASSET_CONTRACT_ID = constants.ASSET_CONTRACT_ID;
export const INDEXER_CONTRACT_ID = constants.SECONDARY_CONTRACT_ID;

export const prisma = new PrismaClient({
  datasources: { db: { url: DATABASE_URL } },
});

function walletFromSeed(seed: number): { seed: number; address: string; keypair: unknown } {
  const keypair = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, seed));
  return { seed, address: keypair.publicKey(), keypair };
}

export const ONBOARDING_WALLET = walletFromSeed(68);
export const MERCHANT_WALLET = walletFromSeed(69);
export const PAYER_WALLET = walletFromSeed(70);
export const PENDING_MERCHANT_OWNER = walletFromSeed(71);
export const ALL_WALLET_ADDRESSES = [
  ONBOARDING_WALLET.address,
  MERCHANT_WALLET.address,
  PAYER_WALLET.address,
  PENDING_MERCHANT_OWNER.address,
];

export const MERCHANT_EMAIL = "e2e-68-merchant@example.test";
export const OPERATOR_EMAIL = "e2e-68-operator@example.test";
export const NON_OPERATOR_EMAIL = "e2e-68-user@example.test";
export const TEST_EMAILS = [
  MERCHANT_EMAIL,
  OPERATOR_EMAIL,
  NON_OPERATOR_EMAIL,
  `wallet_${ONBOARDING_WALLET.address.slice(0, 16)}@wpay.local`,
];

export const TEST_PREFIX = "E2E 68";
export const ONBOARDED_MERCHANT_NAME = `${TEST_PREFIX} Onboarded Shop`;
export const CHECKOUT_MERCHANT_NAME = `${TEST_PREFIX} Checkout Store`;
export const PAYMENT_LINK_MERCHANT_NAME = `${TEST_PREFIX} Link Store`;
export const PENDING_MERCHANT_NAME = `${TEST_PREFIX} Pending Store`;
export const CHECKOUT_INVOICE_NUMBER = "INV-E2E-6801";
export const PAYMENT_LINK_SLUG = "e2e-68-public-link";
export const PAUSED_LINK_SLUG = "e2e-68-paused-link";
export const SEEDED_REGISTRY_IDS = [6801n, 6802n, 6803n, 6804n];

export const INDEXER_CHECKPOINT_LEDGER = 987_655;
export const INDEXER_FAILURE_LEDGER = 987_654;
export const INDEXER_FAILURE_EVENT_INDEX = "e2e-68-1";
export const INDEXER_FAILURE_TX_HASH = "f".repeat(64);
export const INDEXER_FAILURE_REASON = `${TEST_PREFIX} projection mismatch`;

export interface RegisterSession {
  accessToken: string;
  csrfToken: string;
  user: {
    id: string;
    email: string;
    role: string;
    stellarAddress: string | null;
    displayName: string | null;
  };
}

async function parseJsonResponse<T>(response: Response, context: string): Promise<T> {
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${context} failed (${response.status}): ${text}`);
  }
  return JSON.parse(text) as T;
}

export async function registerUser(
  email: string,
  password = TEST_PASSWORD,
): Promise<RegisterSession> {
  const response = await fetch(`${API_URL}/v1/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return parseJsonResponse<RegisterSession>(response, `register ${email}`);
}

export async function loginUser(
  email: string,
  password = TEST_PASSWORD,
): Promise<RegisterSession> {
  const response = await fetch(`${API_URL}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return parseJsonResponse<RegisterSession>(response, `login ${email}`);
}

export async function seedMerchant(input: {
  name: string;
  ownerAddress: string;
  registryId: bigint | null;
  ownerUserId?: string | null;
  status?: "PENDING" | "ACTIVE" | "SUSPENDED";
  website?: string | null;
}): Promise<{ id: string }> {
  return prisma.merchant.create({
    data: {
      name: input.name,
      ownerAddress: input.ownerAddress,
      settlementAddress: input.ownerAddress,
      feeBps: 250,
      status: input.status ?? "PENDING",
      registryId: input.registryId,
      ownerUserId: input.ownerUserId ?? null,
      website: input.website ?? null,
    },
    select: { id: true },
  });
}

export async function cleanupTestData(): Promise<void> {
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { email: { in: TEST_EMAILS } },
        { stellarAddress: { in: ALL_WALLET_ADDRESSES } },
      ],
    },
    select: { id: true },
  });
  const userIds = users.map((user) => user.id);

  const merchants = await prisma.merchant.findMany({
    where: {
      OR: [
        { ownerAddress: { in: ALL_WALLET_ADDRESSES } },
        { name: { startsWith: TEST_PREFIX } },
        { registryId: { in: SEEDED_REGISTRY_IDS } },
      ],
    },
    select: { id: true },
  });
  const merchantIds = merchants.map((merchant) => merchant.id);

  const links = await prisma.paymentLink.findMany({
    where: {
      OR: [
        { slug: { in: [PAYMENT_LINK_SLUG, PAUSED_LINK_SLUG] } },
        ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const linkIds = links.map((link) => link.id);

  const invoices = await prisma.invoice.findMany({
    where: {
      OR: [
        { number: CHECKOUT_INVOICE_NUMBER },
        ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
        ...(linkIds.length > 0 ? [{ paymentLinkId: { in: linkIds } }] : []),
      ],
    },
    select: { id: true, paymentId: true },
  });
  const invoiceIds = invoices.map((invoice) => invoice.id);
  const linkedPaymentIds = invoices
    .map((invoice) => invoice.paymentId)
    .filter((id): id is string => Boolean(id));

  const payments = await prisma.payment.findMany({
    where: {
      OR: [
        ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
        ...(linkedPaymentIds.length > 0 ? [{ id: { in: linkedPaymentIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const paymentIds = payments.map((payment) => payment.id);

  const failures = await prisma.indexerFailure.findMany({
    where: { contractId: INDEXER_CONTRACT_ID },
    select: { id: true },
  });
  const failureIds = failures.map((failure) => failure.id);

  const entityIds = [...merchantIds, ...linkIds, ...invoiceIds, ...paymentIds, ...failureIds];
  let auditFilter: { OR: Array<Record<string, unknown>> } | null = null;
  const auditConditions: Array<Record<string, unknown>> = [];
  if (userIds.length > 0) auditConditions.push({ actorId: { in: userIds } });
  if (entityIds.length > 0) auditConditions.push({ entityId: { in: entityIds } });
  if (auditConditions.length > 0) auditFilter = { OR: auditConditions };

  const operations = [];
  if (auditFilter) operations.push(prisma.auditLog.deleteMany({ where: auditFilter }));
  if (paymentIds.length > 0) {
    operations.push(prisma.refund.deleteMany({ where: { paymentId: { in: paymentIds } } }));
  }
  if (invoiceIds.length > 0) {
    operations.push(prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } }));
  }
  if (paymentIds.length > 0) {
    operations.push(prisma.payment.deleteMany({ where: { id: { in: paymentIds } } }));
  }
  if (linkIds.length > 0) {
    operations.push(prisma.paymentLink.deleteMany({ where: { id: { in: linkIds } } }));
  }
  if (userIds.length > 0) {
    operations.push(prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } }));
    operations.push(prisma.notification.deleteMany({ where: { userId: { in: userIds } } }));
    operations.push(prisma.apiKey.deleteMany({ where: { userId: { in: userIds } } }));
  }
  if (merchantIds.length > 0) {
    operations.push(prisma.notification.deleteMany({ where: { merchantId: { in: merchantIds } } }));
  }
  operations.push(prisma.webhookEndpoint.deleteMany({ where: { merchantId: { in: merchantIds } } }));
  if (merchantIds.length > 0) {
    operations.push(prisma.merchant.deleteMany({ where: { id: { in: merchantIds } } }));
  }
  if (userIds.length > 0) {
    operations.push(prisma.user.deleteMany({ where: { id: { in: userIds } } }));
  }
  operations.push(
    prisma.walletNonce.deleteMany({ where: { address: { in: ALL_WALLET_ADDRESSES } } }),
  );
  operations.push(
    prisma.indexerFailure.deleteMany({ where: { contractId: INDEXER_CONTRACT_ID } }),
  );
  operations.push(
    prisma.indexerCheckpoint.deleteMany({ where: { contractId: INDEXER_CONTRACT_ID } }),
  );

  await prisma.$transaction(operations);
}

export async function installMockWallet(
  page: import("@playwright/test").Page,
  wallet: { address: string },
): Promise<void> {
  const keypair = (wallet as { keypair: unknown }).keypair;
  await page.exposeFunction("__wpaySignTransaction", (xdr: string, networkPassphrase: string) => {
    const transaction = sdk.TransactionBuilder.fromXDR(xdr, networkPassphrase);
    transaction.sign(keypair);
    return transaction.toXDR();
  });
  await page.exposeFunction("__wpaySignMessage", (message: string) =>
    (keypair as { sign: (data: Buffer) => Buffer }).sign(Buffer.from(message, "utf8")).toString("base64"),
  );
  await page.addInitScript(
    ({ address, networkPassphrase }) => {
      const host = window as unknown as {
        __wpaySignTransaction: (xdr: string, passphrase: string) => Promise<string>;
        __wpaySignMessage: (message: string) => Promise<string>;
        freighter: unknown;
      };
      host.freighter = {
        getAddress: async () => ({ address }),
        getPublicKey: async () => address,
        getNetwork: async () => ({ network: "TESTNET", networkPassphrase }),
        signTransaction: async (
          xdr: string,
          options?: { networkPassphrase?: string },
        ) => ({
          signedTxXdr: await host.__wpaySignTransaction(
            xdr,
            options?.networkPassphrase ?? networkPassphrase,
          ),
        }),
        signMessage: async (message: string, options?: { address?: string }) => ({
          signedMessage: await host.__wpaySignMessage(message),
          signerAddress: options?.address ?? address,
        }),
      };
    },
    { address: wallet.address, networkPassphrase: sdk.Networks.TESTNET },
  );
}

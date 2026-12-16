#!/usr/bin/env node
/**
 * Seeds fixtures for the expanded load-test suite and prints K6_* env lines.
 *
 * All API-visible rows are created through the running API. Direct database
 * writes are limited to role/activation state the API cannot self-approve, the
 * on-chain registry id, and a webhook endpoint pointing at the local sink
 * (registration intentionally rejects private URLs in production).
 *
 * Usage:
 *   DATABASE_URL=... K6_API_URL=http://127.0.0.1:4000 node loadtest/seed.cjs
 *   DATABASE_URL=... node loadtest/seed.cjs >> "$GITHUB_ENV"
 */
"use strict";

const path = require("node:path");
const { createRequire } = require("node:module");
const { randomBytes } = require("node:crypto");

const repoRoot = path.resolve(__dirname, "..");
const apiRequire = createRequire(path.join(repoRoot, "apps/api/package.json"));
const { Keypair } = apiRequire("@stellar/stellar-sdk");
const { PrismaClient } = require("@wpay/database");
const constants = require("./constants.cjs");

const base = (process.env.K6_API_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const stubBase = (process.env.K6_STUB_URL ?? "http://127.0.0.1:4200").replace(/\/$/, "");
const sinkBase = (process.env.K6_WEBHOOK_SINK_URL ?? "http://127.0.0.1:4300").replace(/\/$/, "");
const intentInvoiceCount = Math.max(Number(process.env.K6_INTENT_INVOICES_COUNT ?? 40), 1);
const prisma = new PrismaClient();
const run = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
const email = `load-${run}@wpay.test`;
const password = `load-${run}-password`;
const adminEmail = `load-admin-${run}@wpay.test`;
const adminPassword = `load-admin-${run}-password`;
const token = constants.ASSET_CONTRACT_ID;

async function call(method, apiPath, body, accessToken) {
  const response = await fetch(base + apiPath, {
    method,
    headers: {
      "content-type": "application/json",
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${method} ${apiPath} -> ${response.status} ${text}`);
  }
  return parsed;
}

async function requireService(url, label, healthPath = "/health") {
  try {
    const response = await fetch(`${url}${healthPath}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    throw new Error(
      `${label} is not reachable at ${url}${healthPath} (${error instanceof Error ? error.message : String(error)}). ` +
        "Start loadtest/stub-rpc.cjs, loadtest/webhook-sink.cjs and the API first.",
    );
  }
}

(async () => {
  await requireService(stubBase, "stub RPC");
  await requireService(sinkBase, "webhook sink");
  await requireService(base, "API", "/v1/health");
  await fetch(`${stubBase}/__reset`, { method: "POST" });
  await fetch(`${sinkBase}/__reset`, { method: "POST" });

  const ownerAddress = Keypair.random().publicKey();
  const settlementAddress = Keypair.random().publicKey();
  const adminAddress = Keypair.random().publicKey();
  const payer = Keypair.random().publicKey();

  const registered = await call("POST", "/v1/auth/register", { email, password });
  await prisma.user.update({
    where: { id: registered.user.id },
    data: { role: "MERCHANT", stellarAddress: ownerAddress },
  });
  const login = await call("POST", "/v1/auth/login", { email, password });

  const adminRegistered = await call("POST", "/v1/auth/register", {
    email: adminEmail,
    password: adminPassword,
  });
  await prisma.user.update({
    where: { id: adminRegistered.user.id },
    data: { role: "ADMIN", stellarAddress: adminAddress },
  });
  const adminLogin = await call("POST", "/v1/auth/login", {
    email: adminEmail,
    password: adminPassword,
  });

  const merchant = await call(
    "POST",
    "/v1/merchants",
    {
      name: `Load-${run}`,
      ownerAddress,
      settlementAddress,
      feeBps: 250,
      website: "https://loadtest.example.invalid",
    },
    login.accessToken,
  );
  const registryRandom = randomBytes(2).readUInt16BE(0);
  const registryId = 7_000_000_000_000n + BigInt(Date.now()) * 1000n + BigInt(registryRandom);
  await prisma.merchant.update({
    where: { id: merchant.id },
    data: { status: "ACTIVE", registryId },
  });

  const dueAt = new Date(Date.now() + 86_400_000).toISOString();
  const invoice = await call(
    "POST",
    "/v1/invoices",
    {
      merchantId: merchant.id,
      token,
      amount: "10000000",
      dueAt,
      memo: `load-${run}-read`,
    },
    login.accessToken,
  );

  const paymentLink = await call(
    "POST",
    "/v1/payment-links",
    {
      merchantId: merchant.id,
      token,
      amount: "5000000",
      description: `Load ${run} public link`,
      slug: `load-${run}-link`,
    },
    login.accessToken,
  );

  const intentInvoices = [];
  for (let index = 0; index < intentInvoiceCount; index += 1) {
    const created = await call(
      "POST",
      "/v1/invoices",
      {
        merchantId: merchant.id,
        token,
        amount: "2500000",
        dueAt,
        memo: `intent-${run}-${index}`,
      },
      login.accessToken,
    );
    intentInvoices.push(created.number);
  }

  const webhookEndpoint = await prisma.webhookEndpoint.create({
    data: {
      merchantId: merchant.id,
      url: `${sinkBase}/hook`,
      secret: `whsec_load_${run}_${randomBytes(12).toString("hex")}`,
      events: ["payment.settled"],
      active: true,
    },
  });

  const env = {
    K6_RUN: run,
    K6_EMAIL: email,
    K6_PASSWORD: password,
    K6_ADMIN_EMAIL: adminEmail,
    K6_ADMIN_PASSWORD: adminPassword,
    K6_MERCHANT_TOKEN: login.accessToken,
    K6_ADMIN_TOKEN: adminLogin.accessToken,
    K6_MERCHANT_ID: merchant.id,
    K6_MERCHANT_NAME: merchant.name,
    K6_REGISTRY_ID: registryId.toString(),
    K6_TOKEN: token,
    K6_PAYER: payer,
    K6_INVOICE: invoice.number,
    K6_PAYMENT_LINK: paymentLink.slug,
    K6_INTENT_INVOICES: intentInvoices.join(","),
    K6_WEBHOOK_ID: webhookEndpoint.id,
  };
  for (const [key, value] of Object.entries(env)) {
    console.log(`${key}=${value}`);
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());

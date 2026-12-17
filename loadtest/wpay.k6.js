/**
 * Expanded W-Pay k6 load suite.
 *
 * Profiles (PROFILE=smoke|soak|stress):
 *   smoke  - bounded CI run (~35-60s) with all scenarios.
 *   soak   - sustained profile (SOAK_DURATION, default 10m) for staging.
 *   stress - higher arrival rates (STRESS_DURATION, default 2m) to find limits.
 *
 * `loadtest/seed.cjs` creates the merchant, invoices, payment link, webhook
 * endpoint and tokens. Public submit/confirm flows use the local stub RPC via
 * `/__prepare-payment`; webhook deliveries drain to `loadtest/webhook-sink.cjs`.
 *
 * Run:
 *   k6 run -e BASE_URL=http://127.0.0.1:4000 -e STUB_URL=http://127.0.0.1:4200 \
 *     -e SINK_URL=http://127.0.0.1:4300 -e EMAIL=... -e PASSWORD=... \
 *     -e MERCHANT_ID=... -e REGISTRY_ID=... -e TOKEN=... -e PAYER=... \
 *     -e INVOICE=... -e PAYMENT_LINK=... -e INTENT_INVOICES=... \
 *     -e WEBHOOK_ID=... -e RUN=... loadtest/wpay.k6.js
 */
import http from "k6/http";
import { check, sleep } from "k6";
import exec from "k6/execution";
import { Rate } from "k6/metrics";
import { summaryHandler } from "./lib/summary.js";

const baseUrl = (__ENV.BASE_URL || __ENV.K6_API_URL || "http://127.0.0.1:4000").replace(/\/$/, "");
const stubUrl = (__ENV.STUB_URL || __ENV.K6_STUB_URL || "http://127.0.0.1:4200").replace(/\/$/, "");
const sinkUrl = (__ENV.SINK_URL || __ENV.K6_WEBHOOK_SINK_URL || "http://127.0.0.1:4300").replace(
  /\/$/,
  "",
);
const profileName = (__ENV.PROFILE || "smoke").toLowerCase();
const soakDuration = __ENV.SOAK_DURATION || "10m";
const stressDuration = __ENV.STRESS_DURATION || "2m";

const email = __ENV.EMAIL || __ENV.K6_EMAIL;
const password = __ENV.PASSWORD || __ENV.K6_PASSWORD;
const run = __ENV.RUN || __ENV.K6_RUN;
const merchantId = __ENV.MERCHANT_ID || __ENV.K6_MERCHANT_ID;
const registryId = __ENV.REGISTRY_ID || __ENV.K6_REGISTRY_ID;
const tokenContract = __ENV.TOKEN || __ENV.K6_TOKEN;
const payer = __ENV.PAYER || __ENV.K6_PAYER;
const invoice = __ENV.INVOICE || __ENV.K6_INVOICE;
const paymentLink = __ENV.PAYMENT_LINK || __ENV.K6_PAYMENT_LINK;
const intentInvoices = (__ENV.INTENT_INVOICES || __ENV.K6_INTENT_INVOICES || "")
  .split(",")
  .filter(Boolean);
const webhookId = __ENV.WEBHOOK_ID || __ENV.K6_WEBHOOK_ID;

const required = {
  EMAIL: email,
  PASSWORD: password,
  RUN: run,
  MERCHANT_ID: merchantId,
  REGISTRY_ID: registryId,
  TOKEN: tokenContract,
  PAYER: payer,
  INVOICE: invoice,
  PAYMENT_LINK: paymentLink,
  INTENT_INVOICES: intentInvoices.length > 0 ? "set" : "",
  WEBHOOK_ID: webhookId,
};
for (const [key, value] of Object.entries(required)) {
  if (!value) throw new Error(`${key} must be provided via -e or seed env (run loadtest/seed.cjs)`);
}

const loginFailures = new Rate("login_failures");
const flowFailures = new Rate("flow_failures");
const webhookDrained = new Rate("webhook_drained");

const profile = {
  smoke: {
    reads: {
      executor: "ramping-vus",
      exec: "reads",
      startVUs: 0,
      stages: [
        { duration: "10s", target: 10 },
        { duration: "20s", target: 10 },
        { duration: "5s", target: 0 },
      ],
      gracefulRampDown: "5s",
    },
    merchantReads: {
      executor: "ramping-vus",
      exec: "merchantReads",
      startVUs: 0,
      stages: [
        { duration: "10s", target: 5 },
        { duration: "20s", target: 5 },
        { duration: "5s", target: 0 },
      ],
      gracefulRampDown: "5s",
    },
    writes: {
      executor: "constant-arrival-rate",
      exec: "writes",
      rate: 1,
      timeUnit: "1s",
      duration: "30s",
      preAllocatedVUs: 4,
      maxVUs: 12,
    },
    intents: {
      executor: "shared-iterations",
      exec: "paymentIntents",
      vus: 10,
      iterations: 30,
      maxDuration: "30s",
    },
    logins: {
      executor: "ramping-arrival-rate",
      exec: "logins",
      startRate: 1,
      timeUnit: "1s",
      preAllocatedVUs: 8,
      maxVUs: 20,
      stages: [
        { duration: "5s", target: 2 },
        { duration: "5s", target: 3 },
        { duration: "20s", target: 1 },
        { duration: "5s", target: 0 },
      ],
    },
    submitConfirm: {
      executor: "shared-iterations",
      exec: "submitConfirm",
      vus: 3,
      iterations: 12,
      maxDuration: "30s",
    },
    webhookConfirm: {
      executor: "shared-iterations",
      exec: "webhookConfirm",
      vus: 2,
      iterations: 8,
      maxDuration: "25s",
    },
    webhookDrain: {
      executor: "shared-iterations",
      exec: "webhookDrain",
      vus: 1,
      iterations: 1,
      startTime: "20s",
      maxDuration: "45s",
    },
    webhookIterations: 8,
  },
  soak: {
    reads: {
      executor: "ramping-vus",
      exec: "reads",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 20 },
        { duration: soakDuration, target: 20 },
        { duration: "30s", target: 0 },
      ],
      gracefulRampDown: "15s",
    },
    merchantReads: {
      executor: "ramping-vus",
      exec: "merchantReads",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 10 },
        { duration: soakDuration, target: 10 },
        { duration: "30s", target: 0 },
      ],
      gracefulRampDown: "15s",
    },
    writes: {
      executor: "constant-arrival-rate",
      exec: "writes",
      rate: 2,
      timeUnit: "1s",
      duration: soakDuration,
      preAllocatedVUs: 10,
      maxVUs: 30,
    },
    intents: {
      executor: "constant-arrival-rate",
      exec: "paymentIntents",
      rate: 2,
      timeUnit: "1s",
      duration: soakDuration,
      preAllocatedVUs: 10,
      maxVUs: 30,
    },
    logins: {
      executor: "constant-arrival-rate",
      exec: "logins",
      rate: 1,
      timeUnit: "1s",
      duration: soakDuration,
      preAllocatedVUs: 4,
      maxVUs: 12,
    },
    submitConfirm: {
      executor: "shared-iterations",
      exec: "submitConfirm",
      vus: 3,
      iterations: 60,
      maxDuration: "2m",
    },
    webhookConfirm: {
      executor: "shared-iterations",
      exec: "webhookConfirm",
      vus: 3,
      iterations: 30,
      maxDuration: "2m",
    },
    webhookDrain: {
      executor: "shared-iterations",
      exec: "webhookDrain",
      vus: 1,
      iterations: 1,
      startTime: "20s",
      maxDuration: "60s",
    },
    webhookIterations: 30,
  },
  stress: {
    reads: {
      executor: "ramping-vus",
      exec: "reads",
      startVUs: 0,
      stages: [
        { duration: "20s", target: 40 },
        { duration: stressDuration, target: 40 },
        { duration: "30s", target: 0 },
      ],
      gracefulRampDown: "15s",
    },
    merchantReads: {
      executor: "ramping-vus",
      exec: "merchantReads",
      startVUs: 0,
      stages: [
        { duration: "20s", target: 20 },
        { duration: stressDuration, target: 20 },
        { duration: "30s", target: 0 },
      ],
      gracefulRampDown: "15s",
    },
    writes: {
      executor: "constant-arrival-rate",
      exec: "writes",
      rate: 5,
      timeUnit: "1s",
      duration: stressDuration,
      preAllocatedVUs: 20,
      maxVUs: 60,
    },
    intents: {
      executor: "constant-arrival-rate",
      exec: "paymentIntents",
      rate: 10,
      timeUnit: "1s",
      duration: stressDuration,
      preAllocatedVUs: 30,
      maxVUs: 80,
    },
    logins: {
      executor: "ramping-arrival-rate",
      exec: "logins",
      startRate: 1,
      timeUnit: "1s",
      preAllocatedVUs: 12,
      maxVUs: 30,
      stages: [
        { duration: "20s", target: 4 },
        { duration: stressDuration, target: 4 },
        { duration: "20s", target: 0 },
      ],
    },
    submitConfirm: {
      executor: "shared-iterations",
      exec: "submitConfirm",
      vus: 5,
      iterations: 80,
      maxDuration: "2m",
    },
    webhookConfirm: {
      executor: "shared-iterations",
      exec: "webhookConfirm",
      vus: 4,
      iterations: 40,
      maxDuration: "2m",
    },
    webhookDrain: {
      executor: "shared-iterations",
      exec: "webhookDrain",
      vus: 1,
      iterations: 1,
      startTime: "20s",
      maxDuration: "90s",
    },
    webhookIterations: 40,
  },
}[profileName] || null;

if (!profile) {
  throw new Error(`unknown PROFILE=${profileName}; expected smoke, soak or stress`);
}

export const options = {
  scenarios: {
    reads: profile.reads,
    merchant_reads: profile.merchantReads,
    writes: profile.writes,
    payment_intents: profile.intents,
    logins: profile.logins,
    submit_confirm: profile.submitConfirm,
    webhook_confirm: profile.webhookConfirm,
    webhook_drain: profile.webhookDrain,
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    login_failures: ["rate<0.01"],
    flow_failures: ["rate<0.01"],
    webhook_drained: ["rate==1"],
    "http_req_duration{name:health}": ["p(95)<1000"],
    "http_req_duration{name:invoice_lookup}": ["p(95)<1000"],
    "http_req_duration{name:link_lookup}": ["p(95)<1000"],
    "http_req_duration{name:merchant_list}": ["p(95)<1000"],
    "http_req_duration{name:invoice_list}": ["p(95)<1000"],
    "http_req_duration{name:payment_list}": ["p(95)<1000"],
    "http_req_duration{name:analytics_overview}": ["p(95)<1200"],
    "http_req_duration{name:create_invoice}": ["p(95)<1500"],
    "http_req_duration{name:create_link}": ["p(95)<1500"],
    "http_req_duration{name:payment_intent}": ["p(95)<2000"],
    "http_req_duration{name:login}": ["p(95)<3000"],
    "http_req_duration{name:stub_prepare}": ["p(95)<1000"],
    "http_req_duration{name:tx_submit}": ["p(95)<2000"],
    "http_req_duration{name:invoice_confirm}": ["p(95)<3000"],
    "http_req_duration{name:payment_create}": ["p(95)<2000"],
    "http_req_duration{name:payment_confirm}": ["p(95)<3000"],
  },
};

function authHeaders(accessToken) {
  return {
    "content-type": "application/json",
    authorization: `Bearer ${accessToken}`,
  };
}

function jsonHeaders() {
  return { "content-type": "application/json" };
}

function dueTomorrow() {
  return new Date(Date.now() + 86_400_000).toISOString();
}

export function setup() {
  const login = http.post(`${baseUrl}/v1/auth/login`, JSON.stringify({ email, password }), {
    headers: jsonHeaders(),
    tags: { name: "setup_login" },
  });
  const ok =
    (login.status === 200 || login.status === 201) &&
    typeof login.json("accessToken") === "string";
  if (!ok) {
    throw new Error(`setup login failed (${login.status}): ${login.body}`);
  }
  return {
    token: login.json("accessToken"),
    run,
    merchantId,
    registryId,
    tokenContract,
    payer,
    invoice,
    paymentLink,
    intentInvoices,
    webhookId,
    webhookExpected: profile.webhookIterations,
  };
}

export function reads(data) {
  const health = http.get(`${baseUrl}/v1/health`, { tags: { name: "health" } });
  check(health, { "health is 200": (r) => r.status === 200 });

  const lookup = http.get(`${baseUrl}/v1/invoices/public/${data.invoice}`, {
    tags: { name: "invoice_lookup" },
  });
  check(lookup, {
    "invoice lookup is 200": (r) => r.status === 200,
    "invoice number matches": (r) => r.json("number") === data.invoice,
  });

  const link = http.get(`${baseUrl}/v1/payment-links/public/${data.paymentLink}`, {
    tags: { name: "link_lookup" },
  });
  check(link, {
    "link lookup is 200": (r) => r.status === 200,
    "link slug matches": (r) => r.json("slug") === data.paymentLink,
  });

  sleep(0.2);
}

export function merchantReads(data) {
  const headers = authHeaders(data.token);
  const merchants = http.get(`${baseUrl}/v1/merchants`, {
    headers,
    tags: { name: "merchant_list" },
  });
  check(merchants, { "merchant list is 200": (r) => r.status === 200 });

  const invoices = http.get(`${baseUrl}/v1/invoices?merchantId=${data.merchantId}&limit=20`, {
    headers,
    tags: { name: "invoice_list" },
  });
  check(invoices, {
    "invoice list is 200": (r) => r.status === 200,
    "invoice list has items array": (r) => Array.isArray(r.json("items")),
  });

  const payments = http.get(`${baseUrl}/v1/payments?merchantId=${data.merchantId}&limit=20`, {
    headers,
    tags: { name: "payment_list" },
  });
  check(payments, { "payment list is 200": (r) => r.status === 200 });

  const analytics = http.get(
    `${baseUrl}/v1/analytics/overview?merchantId=${data.merchantId}`,
    { headers, tags: { name: "analytics_overview" } },
  );
  check(analytics, {
    "analytics overview is 200": (r) => r.status === 200,
    "analytics overview has merchant": (r) => r.json("merchantId") === data.merchantId,
  });
  sleep(0.2);
}

export function writes(data) {
  const index = exec.scenario.iterationInTest;
  const headers = authHeaders(data.token);
  const invoiceRes = http.post(
    `${baseUrl}/v1/invoices`,
    JSON.stringify({
      merchantId: data.merchantId,
      token: data.tokenContract,
      amount: "1000000",
      dueAt: dueTomorrow(),
      memo: `write-${data.run}-${index}`,
    }),
    { headers, tags: { name: "create_invoice" } },
  );
  const invoiceOk = check(invoiceRes, {
    "create invoice is 201": (r) => r.status === 201 || r.status === 200,
    "created invoice has a number": (r) => /^INV-\d{6}-[A-F0-9]{16}$/.test(String(r.json("number"))),
  });

  const slug = `load-${data.run}-w${index}`;
  const linkRes = http.post(
    `${baseUrl}/v1/payment-links`,
    JSON.stringify({
      merchantId: data.merchantId,
      token: data.tokenContract,
      amount: "1000000",
      description: `Load write ${index}`,
      slug,
    }),
    { headers, tags: { name: "create_link" } },
  );
  const linkOk = check(linkRes, {
    "create payment link is 201": (r) => r.status === 201 || r.status === 200,
    "payment link slug matches": (r) => r.json("slug") === slug,
  });
  flowFailures.add(!(invoiceOk && linkOk));
}

export function paymentIntents(data) {
  const index = exec.scenario.iterationInTest;
  const number = data.intentInvoices[index % data.intentInvoices.length];
  const response = http.post(
    `${baseUrl}/v1/invoices/public/${number}/intent`,
    JSON.stringify({ payer: data.payer }),
    { headers: jsonHeaders(), tags: { name: "payment_intent" } },
  );
  const ok = check(response, {
    "payment intent is 200 or 201": (r) => r.status === 200 || r.status === 201,
    "payment intent returns an xdr envelope": (r) => typeof r.json("xdr") === "string",
    "payment intent exposes paymentId": (r) => typeof r.json("paymentId") === "string",
  });
  flowFailures.add(!ok);
}

export function logins() {
  const login = http.post(`${baseUrl}/v1/auth/login`, JSON.stringify({ email, password }), {
    headers: jsonHeaders(),
    tags: { name: "login" },
  });
  const ok = check(login, {
    "login is 200 or 201": (r) => r.status === 200 || r.status === 201,
    "login returns a token": (r) => typeof r.json("accessToken") === "string",
  });
  loginFailures.add(!ok);
  sleep(0.1);
}

export function submitConfirm(data) {
  const index = exec.scenario.iterationInTest;
  const amount = "1000000";
  const headers = authHeaders(data.token);

  const invoiceRes = http.post(
    `${baseUrl}/v1/invoices`,
    JSON.stringify({
      merchantId: data.merchantId,
      token: data.tokenContract,
      amount,
      dueAt: dueTomorrow(),
      memo: `submit-${data.run}-${index}`,
    }),
    { headers, tags: { name: "invoice_for_confirm" } },
  );
  const invoiceOk = check(invoiceRes, {
    "submit fixture invoice created": (r) => r.status === 200 || r.status === 201,
    "fixture invoice has number": (r) => typeof r.json("number") === "string",
  });
  flowFailures.add(!invoiceOk);
  if (!invoiceOk) return;
  const number = invoiceRes.json("number");

  const prepared = http.post(
    `${stubUrl}/__prepare-payment`,
    JSON.stringify({
      payer: data.payer,
      merchantId: data.registryId,
      token: data.tokenContract,
      amount,
      memo: number,
    }),
    { headers: jsonHeaders(), tags: { name: "stub_prepare" } },
  );
  const preparedOk = check(prepared, {
    "stub builds signed payment": (r) => r.status === 200 && typeof r.json("xdr") === "string",
  });
  flowFailures.add(!preparedOk);
  if (!preparedOk) return;

  const submitted = http.post(
    `${baseUrl}/v1/transactions/submit`,
    JSON.stringify({ xdr: prepared.json("xdr") }),
    { headers: jsonHeaders(), tags: { name: "tx_submit" } },
  );
  const submittedOk = check(submitted, {
    "transaction submit is 200 or 201": (r) => r.status === 200 || r.status === 201,
    "transaction is successful": (r) => r.json("status") === "SUCCESS",
    "transaction returns hash": (r) => typeof r.json("hash") === "string",
  });
  flowFailures.add(!submittedOk);
  if (!submittedOk) return;

  const confirmed = http.post(
    `${baseUrl}/v1/invoices/public/${number}/confirm`,
    JSON.stringify({ txHash: submitted.json("hash") }),
    { headers: jsonHeaders(), tags: { name: "invoice_confirm" } },
  );
  const confirmedOk = check(confirmed, {
    "invoice confirm is 200 or 201": (r) => r.status === 200 || r.status === 201,
    "invoice is paid": (r) => r.json("status") === "PAID",
  });
  flowFailures.add(!confirmedOk);
}

export function webhookConfirm(data) {
  const index = exec.scenario.iterationInTest;
  const amount = "1000000";
  const headers = authHeaders(data.token);

  const created = http.post(
    `${baseUrl}/v1/payments`,
    JSON.stringify({
      merchantId: data.merchantId,
      token: data.tokenContract,
      amount,
      payerAddress: data.payer,
    }),
    {
      headers: { ...headers, "idempotency-key": `load-${data.run}-wh-${index}` },
      tags: { name: "payment_create" },
    },
  );
  const createdOk = check(created, {
    "payment create is 200 or 201": (r) => r.status === 200 || r.status === 201,
    "payment create returns payment id": (r) => typeof r.json("payment.id") === "string",
  });
  flowFailures.add(!createdOk);
  if (!createdOk) return;
  const paymentId = created.json("payment.id");

  const prepared = http.post(
    `${stubUrl}/__prepare-payment`,
    JSON.stringify({
      payer: data.payer,
      merchantId: data.registryId,
      token: data.tokenContract,
      amount,
      memo: "",
    }),
    { headers: jsonHeaders(), tags: { name: "stub_prepare" } },
  );
  const preparedOk = check(prepared, {
    "stub builds signed payment": (r) => r.status === 200 && typeof r.json("xdr") === "string",
  });
  flowFailures.add(!preparedOk);
  if (!preparedOk) return;

  const submitted = http.post(
    `${baseUrl}/v1/transactions/submit`,
    JSON.stringify({ xdr: prepared.json("xdr") }),
    { headers: jsonHeaders(), tags: { name: "tx_submit" } },
  );
  const submittedOk = check(submitted, {
    "transaction submit is 200 or 201": (r) => r.status === 200 || r.status === 201,
    "transaction is successful": (r) => r.json("status") === "SUCCESS",
  });
  flowFailures.add(!submittedOk);
  if (!submittedOk) return;

  const confirmed = http.post(
    `${baseUrl}/v1/payments/${paymentId}/confirm`,
    JSON.stringify({ txHash: submitted.json("hash") }),
    { headers, tags: { name: "payment_confirm" } },
  );
  const confirmedOk = check(confirmed, {
    "payment confirm is 200 or 201": (r) => r.status === 200 || r.status === 201,
    "payment is settled": (r) => r.json("status") === "SETTLED",
  });
  flowFailures.add(!confirmedOk);
}

export function webhookDrain(data) {
  const maxAttempts = Number(__ENV.DRAIN_POLL_ATTEMPTS || 45);
  let delivered = 0;
  let pending = 0;
  let sinkReceived = 0;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const deliveries = http.get(`${baseUrl}/v1/webhooks/${data.webhookId}/deliveries`, {
      headers: authHeaders(data.token),
      tags: { name: "webhook_deliveries" },
    });
    if (deliveries.status === 200) {
      const items = deliveries.json("items") || [];
      delivered = items.filter((item) => item.status === "DELIVERED").length;
      pending = items.filter((item) => item.status === "PENDING").length;
    }
    const stats = http.get(`${sinkUrl}/stats`, { tags: { name: "webhook_sink_stats" } });
    if (stats.status === 200) sinkReceived = stats.json("received") || 0;
    if (delivered >= data.webhookExpected && pending === 0 && sinkReceived >= data.webhookExpected) {
      break;
    }
    sleep(1);
  }
  const ok = check(
    { delivered, pending, sinkReceived, expected: data.webhookExpected },
    {
      "webhook deliveries drained to sink": (value) =>
        value.delivered >= value.expected &&
        value.pending === 0 &&
        value.sinkReceived >= value.expected,
    },
  );
  webhookDrained.add(ok);
}

const k6HandleSummary = summaryHandler(profileName, "/tmp/wpay-k6-summary.json");
export function handleSummary(data) {
  return k6HandleSummary(data);
}

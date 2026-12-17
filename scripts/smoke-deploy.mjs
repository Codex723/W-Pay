#!/usr/bin/env node
import { smoke } from "./lib/smoke-deploy.mjs";

const baseUrl = process.argv[2] || process.env.API_PUBLIC_URL;
if (!baseUrl) {
  console.error("usage: node scripts/smoke-deploy.mjs <api-url> (or set API_PUBLIC_URL)");
  process.exit(2);
}

const report = await smoke(baseUrl, {
  attempts: Number(process.env.SMOKE_ATTEMPTS || 10),
  timeoutMs: Number(process.env.SMOKE_TIMEOUT_MS || 10_000),
});
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exitCode = 1;

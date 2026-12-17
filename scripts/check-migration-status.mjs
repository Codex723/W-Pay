#!/usr/bin/env node
// Usage: <output of prisma migrate status> | check-migration-status.mjs <exit code>
import { readFileSync } from "node:fs";
import { migrationStatusAllowsDeploy } from "./lib/deploy-gate.mjs";

const exitCode = Number(process.argv[2] ?? 1);
const result = migrationStatusAllowsDeploy(exitCode, readFileSync(0, "utf8"));
if (!result.ok) {
  console.error(`::error::${result.reason}; no migration was applied`);
  process.exit(1);
}
console.log(result.reason);

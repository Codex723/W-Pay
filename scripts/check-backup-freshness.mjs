#!/usr/bin/env node
import { backupIsFresh } from "./lib/deploy-gate.mjs";

const { GITHUB_API_URL = "https://api.github.com", GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
const maxAgeHours = Number(process.env.BACKUP_MAX_AGE_HOURS || 24);

const response = await fetch(
  `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/workflows/backup.yml/runs?branch=main&status=success&per_page=1`,
  {
    headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(20_000),
  },
);
if (!response.ok) {
  console.error(`::error::could not list backup runs: HTTP ${response.status}`);
  process.exit(1);
}

const { workflow_runs: runs } = await response.json();
const result = backupIsFresh(runs, { maxAgeHours });
if (!result.ok) {
  console.error(`::error::${result.reason}. Run "gh workflow run backup.yml" and deploy again.`);
  process.exit(1);
}
console.log(result.reason);

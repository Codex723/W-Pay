import assert from "node:assert/strict";
import test from "node:test";
import { backupIsFresh, migrationStatusAllowsDeploy } from "./deploy-gate.mjs";

const now = Date.parse("2026-01-02T00:00:00Z");
const run = (conclusion, updated_at) => ({ conclusion, updated_at, html_url: "run" });

test("a successful backup inside the window passes", () => {
  assert.equal(backupIsFresh([run("success", "2026-01-01T12:00:00Z")], { now }).ok, true);
});

test("stale, failed, missing and undated backups are refused", () => {
  for (const runs of [
    [run("success", "2025-12-30T00:00:00Z")],
    [run("failure", "2026-01-01T12:00:00Z")],
    [run("success", undefined)],
    [],
    undefined,
  ]) {
    assert.equal(backupIsFresh(runs, { now }).ok, false);
  }
});

test("pending migrations are allowed", () => {
  const output = "Following migrations have not yet been applied:\n0010_next";
  assert.equal(migrationStatusAllowsDeploy(1, output).ok, true);
  assert.equal(migrationStatusAllowsDeploy(0, "Database schema is up to date!").ok, true);
});

test("drift, failed migrations and connection errors are refused", () => {
  for (const output of [
    "Your local migration history and the migrations table from your database are different:",
    "Following migration have failed:",
    "Error: P1001: Can't reach database server",
    "",
  ]) {
    assert.equal(migrationStatusAllowsDeploy(1, output).ok, false);
  }
});

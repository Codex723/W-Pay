#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(scriptDir, "..");
const repoRoot = resolve(packageDir, "..", "..");

function isLocalDatabaseUrl(value) {
  try {
    const url = new URL(value);
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: repoRoot,
    encoding: "utf8",
    ...options,
  });
}

function fail(message, output = "") {
  console.error(message);
  if (output.trim()) console.error(output.trim());
  process.exit(1);
}

async function waitForContainer(name) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const ready = run("docker", ["exec", name, "pg_isready", "-U", "wpay", "-d", "wpay"], {
      encoding: "utf8",
    });
    if (ready.status === 0) return;
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  fail("disposable PostgreSQL container did not become ready in time");
}

async function main() {
  let databaseUrl = process.env.MIGRATION_TEST_DATABASE_URL;
  if (databaseUrl && !/^postgres(?:ql)?:\/\//.test(databaseUrl)) {
    fail("MIGRATION_TEST_DATABASE_URL must be a PostgreSQL connection URL");
  }

  if (!databaseUrl && process.env.DATABASE_URL && isLocalDatabaseUrl(process.env.DATABASE_URL)) {
    databaseUrl = process.env.DATABASE_URL;
    console.log("Using local DATABASE_URL for migration regression tests");
  }

  let container = "";
  try {
    if (!databaseUrl) {
      const name = `wpay-migrations-${process.pid}-${randomBytes(3).toString("hex")}`;
      const started = run("docker", [
        "run",
        "--rm",
        "-d",
        "--name",
        name,
        "-e",
        "POSTGRES_USER=wpay",
        "-e",
        "POSTGRES_PASSWORD=wpay",
        "-e",
        "POSTGRES_DB=wpay",
        "-p",
        "127.0.0.1::5432",
        "postgres:16-alpine",
      ]);
      if (started.error) fail(`Failed to start disposable PostgreSQL via Docker: ${started.error.message}`);
      if (started.status !== 0) fail("Failed to start disposable PostgreSQL via Docker", started.stderr || started.stdout);
      container = name;

      const port = run("docker", ["port", name, "5432/tcp"]);
      if (port.status !== 0) fail("Could not determine disposable PostgreSQL port", port.stderr || port.stdout);
      const address = port.stdout.trim().split("\n")[0]?.trim();
      if (!address) fail("Could not determine disposable PostgreSQL port");
      await waitForContainer(name);
      databaseUrl = `postgresql://wpay:wpay@${address}/wpay?schema=public`;
      console.log(`Started disposable PostgreSQL container ${name} at ${address}`);
    }

    const generated = run("pnpm", ["--filter", "@wpay/database", "generate"], { stdio: "inherit" });
    if (generated.status !== 0) process.exit(generated.status ?? 1);

    const require = createRequire(join(repoRoot, "package.json"));
    const vitestCli = require.resolve("vitest/vitest.mjs");
    const result = spawnSync(
      process.execPath,
      [vitestCli, "run", "src/migrations.integration.test.ts"],
      {
        cwd: packageDir,
        stdio: "inherit",
        env: { ...process.env, MIGRATION_TEST_DATABASE_URL: databaseUrl },
      },
    );
    if (result.error) fail(`Failed to start migration test runner: ${result.error.message}`);
    if (result.status !== 0) process.exit(result.status ?? 1);
  } finally {
    if (container) {
      run("docker", ["rm", "-f", container], { stdio: "ignore" });
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

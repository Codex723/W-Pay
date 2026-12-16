/**
 * Builds the browser apps and their workspace dependencies exactly once per
 * Playwright run, even though Playwright starts the web servers concurrently.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const cacheDir = path.join(root, "node_modules/.cache");
const lock = path.join(cacheDir, "wpay-playwright-build.lock");
const done = path.join(cacheDir, "wpay-playwright-build.done");
const runId = process.env.WPAY_PLAYWRIGHT_BUILD_ID ?? "local";
fs.mkdirSync(cacheDir, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const deadline = Date.now() + 5 * 60_000;

while (true) {
  try {
    fs.mkdirSync(lock);
    break;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const age = Date.now() - fs.statSync(lock).mtimeMs;
    if (age > 10 * 60_000) {
      fs.rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (Date.now() > deadline) throw new Error("timed out waiting for the build lock");
    await sleep(500);
  }
}

try {
  const alreadyBuilt =
    fs.existsSync(done) && fs.readFileSync(done, "utf8").trim() === runId;
  if (!alreadyBuilt) {
    const build = spawnSync(
      "pnpm",
      [
        "exec",
        "turbo",
        "build",
        "--filter=@wpay/web...",
        "--filter=@wpay/merchant-dashboard...",
        "--filter=@wpay/admin-dashboard...",
        "--filter=@wpay/mobile...",
      ],
      {
        cwd: root,
        stdio: "inherit",
        shell: process.platform === "win32",
        env: {
          ...process.env,
          NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4100",
          NEXT_TELEMETRY_DISABLED: "1",
          VITE_API_URL: process.env.VITE_API_URL ?? "http://localhost:4100",
          VITE_CHECKOUT_URL: process.env.VITE_CHECKOUT_URL ?? "http://localhost:3100",
        },
      },
    );
    if (build.status !== 0) process.exit(build.status ?? 1);
    fs.writeFileSync(done, `${runId}\n`);
  }
} finally {
  fs.rmSync(lock, { recursive: true, force: true });
}

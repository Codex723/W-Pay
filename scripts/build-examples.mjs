#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entryPoints = [
  "examples/quickstart.ts",
  "examples/payment-link.ts",
  "examples/bootstrap-merchant.ts",
  "examples/webhook-receiver.ts",
].map((entry) => path.join(root, entry));

const outDir = path.join(root, "dist", "examples");
fs.rmSync(outDir, { recursive: true, force: true });

await build({
  entryPoints,
  outdir: outDir,
  bundle: true,
  platform: "node",
  format: "esm",
  outExtension: { ".js": ".mjs" },
  target: "node22",
  sourcemap: true,
  logLevel: "info",
  alias: {
    "@wpay/sdk": path.join(root, "packages", "sdk", "src", "index.ts"),
    "@wpay/shared": path.join(root, "packages", "shared", "src", "index.ts"),
    "@wpay/types": path.join(root, "packages", "types", "src", "index.ts"),
    "@wpay/config": path.join(root, "packages", "config", "src", "index.ts"),
  },
});
console.log("Built examples into dist/examples/");

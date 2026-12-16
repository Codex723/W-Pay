/**
 * Checks production Next.js route bundles against the gzip budgets in
 * scripts/bundle-budget.json. First-load JS is every chunk listed for `/` in
 * .next/app-build-manifest.json; the route chunk is the app/page-*.js file.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const budgets = JSON.parse(fs.readFileSync(path.join(root, "scripts/bundle-budget.json"), "utf8"));
const args = process.argv.slice(2);
const all = args.includes("--all");
let requested = all ? Object.keys(budgets) : [];
const appFlag = args.indexOf("--app");
if (appFlag !== -1) requested = [args[appFlag + 1]].filter(Boolean);
if (requested.length === 0) {
  console.error("usage: check-bundle-budget.mjs --all | --app <web|merchant-dashboard|admin-dashboard>");
  process.exit(2);
}

function listJs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listJs(full);
    return entry.name.endsWith(".js") ? [full] : [];
  });
}

let failed = false;
console.log("Bundle budgets (gzip kB, route /):");
for (const app of requested) {
  const budget = budgets[app];
  if (!budget) {
    console.error(`Unknown app "${app}"`);
    process.exit(2);
  }
  const nextDir = path.join(root, "apps", app, ".next");
  const manifestPath = path.join(nextDir, "app-build-manifest.json");
  if (!fs.existsSync(manifestPath)) {
    console.error(`Missing ${manifestPath}; run the production build first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const initial = manifest.pages?.["/page"];
  if (!Array.isArray(initial) || initial.length === 0) {
    console.error(`${app}: no "/" entry in app-build-manifest.json`);
    process.exit(1);
  }
  const sizes = initial.map((rel) => {
    const file = path.join(nextDir, rel);
    const buffer = fs.readFileSync(file);
    return {
      rel,
      raw: buffer.length,
      gzip: zlib.gzipSync(buffer).length,
      text: buffer.toString("utf8"),
    };
  });
  const firstLoadKb = sizes.reduce((sum, item) => sum + item.gzip, 0) / 1000;
  const routeChunkKb =
    sizes
      .filter((item) => /(^|\/)app\/page-[^/]+\.js$/.test(item.rel))
      .reduce((sum, item) => sum + item.gzip, 0) / 1000;
  const initialSet = new Set(initial.map((rel) => path.join(nextDir, rel)));
  const runtimeChunk = /^(framework|main|main-app|polyfills|webpack)[.-]/;
  const asyncChunks = listJs(path.join(nextDir, "static", "chunks"))
    .filter((file) => !initialSet.has(file) && !runtimeChunk.test(path.basename(file)))
    .map((file) => zlib.gzipSync(fs.readFileSync(file)).length / 1000);
  const largestAsyncKb = asyncChunks.length ? Math.max(...asyncChunks) : 0;

  const problems = [];
  if (firstLoadKb > budget.firstLoadKb) {
    problems.push(`first-load JS ${firstLoadKb.toFixed(1)} kB exceeds ${budget.firstLoadKb} kB`);
  }
  if (routeChunkKb > budget.routeChunkKb) {
    problems.push(`route chunk ${routeChunkKb.toFixed(1)} kB exceeds ${budget.routeChunkKb} kB`);
  }
  for (const marker of budget.forbiddenInitial ?? []) {
    const matches = sizes.filter((item) => item.text.includes(marker)).map((item) => item.rel);
    if (matches.length) {
      problems.push(`initial JS contains forbidden marker "${marker}": ${matches.join(", ")}`);
    }
  }
  const warn = firstLoadKb > budget.firstLoadKb * 0.9 || routeChunkKb > budget.routeChunkKb * 0.9;
  console.log(
    `- @wpay/${app}: first-load JS ${firstLoadKb.toFixed(1)} kB / ${budget.firstLoadKb} kB, ` +
      `route chunk ${routeChunkKb.toFixed(1)} kB / ${budget.routeChunkKb} kB, ` +
      `largest lazy chunk ${largestAsyncKb.toFixed(1)} kB`,
  );
  if (problems.length) {
    failed = true;
    for (const problem of problems) console.error(`  FAIL: ${problem}`);
  } else if (warn) {
    console.warn("  WARN: bundle is above 90% of its budget");
  }
}

if (failed) process.exit(1);

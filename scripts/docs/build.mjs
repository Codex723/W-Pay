#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../lib/docs-site.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = path.join(root, "docs", "dist");
const { pages, outDir: output } = buildSite({ root, outDir });
console.log(`Built ${pages.length} static docs pages in ${path.relative(root, output)}/`);
console.log(`Open ${path.relative(root, path.join(output, "index.html"))}`);

#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkDocLinks } from "./lib/doc-links.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const result = checkDocLinks(root);
if (result.errors.length > 0) {
  for (const error of result.errors) console.error(`FAIL ${error}`);
  console.error(`Documentation link check failed with ${result.errors.length} error(s).`);
  process.exit(1);
}
console.log(`Documentation link check passed (${result.files.length} Markdown files).`);

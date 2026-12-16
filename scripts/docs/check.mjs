#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkDocs } from "../lib/docs-check.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { files, errors } = checkDocs(root);
if (errors.length > 0) {
  console.error(`Documentation check failed with ${errors.length} error(s):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Documentation check passed (${files.length} Markdown files, local links, anchors and fences).`);

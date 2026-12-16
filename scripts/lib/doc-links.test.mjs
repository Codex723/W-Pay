import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkDocLinks } from "./doc-links.mjs";

function makeRepo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wpay-links-"));
  for (const [relative, content] of Object.entries(files)) {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  }
  return root;
}

test("link check accepts valid local links, anchors, images and ignores code", () => {
  const root = makeRepo({
    "CHANGELOG.md": "# Changelog\n\n- [Release policy](docs/RELEASING.md#versioning-scheme)\n",
    "docs/RELEASING.md": "# Releasing\n\n## Versioning scheme\n\n![Logo](assets/mark.svg)\n",
    "docs/assets/mark.svg": "<svg />",
  });
  try {
    const result = checkDocLinks(root);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.files.sort(), ["CHANGELOG.md", "docs/RELEASING.md"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("link check reports broken links, missing anchors and escapes", () => {
  const root = makeRepo({
    "README.md": [
      "# Readme",
      "[Missing](docs/MISSING.md)",
      "[Bad anchor](docs/GUIDE.md#no-such-heading)",
      "[Escape](../outside.md)",
      "Ignored inline `[Ignored](missing.md)`",
      "```md",
      "[Fenced](missing.md)",
      "```",
    ].join("\n"),
    "docs/GUIDE.md": "# Guide\n\n## Start here\n",
  });
  try {
    const result = checkDocLinks(root);
    assert.deepEqual(result.errors.sort(), [
      "README.md: broken link docs/MISSING.md",
      "README.md: link escapes repository ../outside.md",
      "README.md: missing heading anchor docs/GUIDE.md#no-such-heading",
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

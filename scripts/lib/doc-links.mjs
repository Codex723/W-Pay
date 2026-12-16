import fs from "node:fs";
import path from "node:path";

const ROOT_FILES = [
  "README.md",
  "CONTRIBUTING.md",
  "CHANGELOG.md",
  "DEPLOYMENTS.md",
  "ROADMAP.md",
  "SECURITY.md",
];

function collectMarkdownFiles(root) {
  const files = [];
  for (const name of ROOT_FILES) {
    if (fs.existsSync(path.join(root, name))) files.push(name);
  }
  const docsDir = path.join(root, "docs");
  if (!fs.existsSync(docsDir)) return files;
  const walk = (relativeDir) => {
    const absoluteDir = path.join(root, relativeDir);
    for (const entry of fs.readdirSync(absoluteDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = path.posix.join(relativeDir, entry.name);
      if (entry.isDirectory()) walk(relative);
      else if (entry.name.endsWith(".md")) files.push(relative);
    }
  };
  walk("docs");
  return files;
}

function stripFences(markdown) {
  const lines = [];
  let fence = null;
  for (const line of markdown.split("\n")) {
    const match = line.match(/^\s*(```+|~~~+)/);
    if (match) {
      if (!fence) fence = match[1][0];
      else if (match[1][0] === fence) fence = null;
      continue;
    }
    lines.push(fence ? "" : line);
  }
  return lines.join("\n");
}

function slugHeadings(markdown) {
  const counts = new Map();
  const anchors = new Set();
  for (const line of stripFences(markdown).split("\n")) {
    const match = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (!match) continue;
    const base = match[1]
      .toLowerCase()
      .replace(/[`*_~[\]]/g, "")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s/g, "-");
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    anchors.add(seen === 0 ? base : `${base}-${seen}`);
  }
  return anchors;
}

function extractLinks(markdown) {
  const links = [];
  for (const line of stripFences(markdown).split("\n")) {
    const withoutInlineCode = line.replace(/`[^`]*`/g, "");
    const pattern = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g;
    for (const match of withoutInlineCode.matchAll(pattern)) links.push(match[1]);
  }
  return links;
}

export function checkDocLinks(root) {
  const files = collectMarkdownFiles(root);
  const errors = [];
  const anchorCache = new Map();
  for (const file of files) {
    const markdown = fs.readFileSync(path.join(root, file), "utf8");
    const fromDir = path.posix.dirname(file);
    for (const rawUrl of extractLinks(markdown)) {
      if (/^(?:https?:|mailto:|tel:|data:|#)/i.test(rawUrl)) continue;
      const hashIndex = rawUrl.indexOf("#");
      const rawPath = hashIndex === -1 ? rawUrl : rawUrl.slice(0, hashIndex);
      const anchor = hashIndex === -1 ? "" : rawUrl.slice(hashIndex + 1);
      let decoded;
      try {
        decoded = decodeURIComponent(rawPath);
      } catch {
        errors.push(`${file}: malformed link ${rawUrl}`);
        continue;
      }
      const resolved = path.posix.normalize(path.posix.join(fromDir === "." ? "" : fromDir, decoded));
      if (resolved.startsWith("../") || path.posix.isAbsolute(resolved)) {
        errors.push(`${file}: link escapes repository ${rawUrl}`);
        continue;
      }
      const target = path.join(root, resolved);
      if (!fs.existsSync(target)) {
        errors.push(`${file}: broken link ${rawUrl}`);
        continue;
      }
      if (anchor && resolved.endsWith(".md")) {
        if (!anchorCache.has(resolved)) {
          anchorCache.set(resolved, slugHeadings(fs.readFileSync(target, "utf8")));
        }
        let decodedAnchor = anchor;
        try {
          decodedAnchor = decodeURIComponent(anchor);
        } catch {
          errors.push(`${file}: malformed anchor ${rawUrl}`);
          continue;
        }
        if (!anchorCache.get(resolved).has(decodedAnchor.toLowerCase())) {
          errors.push(`${file}: missing heading anchor ${rawUrl}`);
        }
      }
    }
  }
  return { files, errors };
}

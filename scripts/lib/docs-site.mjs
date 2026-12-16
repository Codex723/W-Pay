import fs from "node:fs";
import path from "node:path";
import { extractHeadings, renderMarkdown } from "./markdown.mjs";

const REPO_BLOB = "https://github.com/Win-Pay/W-Pay/blob/main";

function outputName(relative) {
  if (relative === "docs/DEVELOPER_PORTAL.md") return "index.html";
  if (relative === "README.md") return "readme.html";
  if (relative === "examples/README.md") return "examples.html";
  const base = path.posix.basename(relative, ".md").toLowerCase();
  return `${base}.html`;
}

function collectPages(root) {
  const pages = new Map();
  const add = (relative) => {
    if (pages.has(relative)) return;
    const absolute = path.join(root, relative);
    if (!fs.existsSync(absolute)) return;
    const name = outputName(relative);
    if ([...pages.values()].some((page) => page.output === name)) {
      throw new Error(`docs output collision for ${name}`);
    }
    pages.set(relative, { relative, absolute, output: name });
  };
  add("docs/DEVELOPER_PORTAL.md");
  add("README.md");
  add("examples/README.md");
  for (const name of ["CONTRIBUTING.md", "DEPLOYMENTS.md", "ROADMAP.md", "SECURITY.md", "CHANGELOG.md"]) {
    add(name);
  }
  const docsDir = path.join(root, "docs");
  if (fs.existsSync(docsDir)) {
    for (const entry of fs.readdirSync(docsDir).sort()) {
      if (entry.endsWith(".md")) add(path.posix.join("docs", entry));
    }
  }
  return pages;
}

function copyAssets(root, outDir) {
  const assets = path.join(root, "docs", "assets");
  if (!fs.existsSync(assets)) return;
  const target = path.join(outDir, "assets");
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(assets, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    fs.copyFileSync(path.join(assets, entry.name), path.join(target, entry.name));
  }
}

const STYLE = `
:root { color-scheme: light dark; --fg: #1b1f24; --muted: #59636e; --bg: #ffffff; --code: #f4f6f8; --link: #0969da; --border: #d1d9e0; }
@media (prefers-color-scheme: dark) { :root { --fg: #e6edf3; --muted: #9198a1; --bg: #0d1117; --code: #161b22; --link: #4493f8; --border: #30363d; } }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg); }
header.site { border-bottom: 1px solid var(--border); padding: 0.75rem 1.25rem; display: flex; flex-wrap: wrap; gap: 0.75rem 1.25rem; align-items: center; }
header.site strong { margin-right: auto; }
header.site a { color: var(--link); text-decoration: none; }
header.site a:hover { text-decoration: underline; }
main { max-width: 920px; margin: 0 auto; padding: 1.5rem 1.25rem 4rem; }
h1, h2, h3, h4 { line-height: 1.25; }
a { color: var(--link); }
code { background: var(--code); padding: 0.1em 0.3em; border-radius: 4px; font-size: 0.9em; }
pre { background: var(--code); padding: 1rem; overflow-x: auto; border-radius: 6px; border: 1px solid var(--border); }
pre code { padding: 0; background: transparent; }
table { border-collapse: collapse; width: 100%; margin: 1rem 0; display: block; overflow-x: auto; }
th, td { border: 1px solid var(--border); padding: 0.4rem 0.6rem; text-align: left; vertical-align: top; }
blockquote { margin: 1rem 0; padding: 0.25rem 1rem; border-left: 4px solid var(--border); color: var(--muted); }
img { max-width: 100%; }
footer { border-top: 1px solid var(--border); color: var(--muted); padding: 1rem 1.25rem; font-size: 0.85rem; }
`.trim();

const NAV = [
  ["index.html", "Developer portal"],
  ["quickstart.html", "Quickstart"],
  ["api.html", "API reference"],
  ["errors.html", "Errors"],
  ["examples.html", "Examples"],
  ["environment.html", "Environment"],
];

export function buildSite({ root, outDir }) {
  const pages = collectPages(root);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  copyAssets(root, outDir);

  const byRelative = new Map([...pages.values()].map((page) => [page.relative, page.output]));
  const assetFiles = new Set();
  const assetsDir = path.join(root, "docs", "assets");
  if (fs.existsSync(assetsDir)) {
    for (const entry of fs.readdirSync(assetsDir)) assetFiles.add(`docs/assets/${entry}`);
  }

  for (const page of pages.values()) {
    const markdown = fs.readFileSync(page.absolute, "utf8");
    const fromDir = path.posix.dirname(page.relative);
    const rewriteUrl = (rawUrl, kind) => {
      if (/^(?:https?:|mailto:|tel:|data:|#)/i.test(rawUrl)) return rawUrl;
      const hashIndex = rawUrl.indexOf("#");
      const rawPath = hashIndex === -1 ? rawUrl : rawUrl.slice(0, hashIndex);
      const anchor = hashIndex === -1 ? "" : rawUrl.slice(hashIndex);
      if (!rawPath) return rawUrl;
      let decoded;
      try {
        decoded = decodeURIComponent(rawPath);
      } catch {
        return rawUrl;
      }
      const resolved = path.posix.normalize(path.posix.join(fromDir === "." ? "" : fromDir, decoded));
      if (byRelative.has(resolved)) {
        return `${byRelative.get(resolved)}${anchor}`;
      }
      if (assetFiles.has(resolved)) {
        return `assets/${path.posix.basename(resolved)}${anchor}`;
      }
      const absolute = path.join(root, resolved);
      if (fs.existsSync(absolute)) {
        if (kind === "image") return `${REPO_BLOB}/${resolved}`;
        return `${REPO_BLOB}/${resolved}${anchor}`;
      }
      return rawUrl;
    };

    const headings = extractHeadings(markdown);
    const title = headings[0]?.text.replace(/`/g, "") ?? page.relative;
    const body = renderMarkdown(markdown, { rewriteUrl });
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title.replaceAll("&", "&amp;").replaceAll("<", "&lt;")} — W-Pay docs</title>
<style>${STYLE}</style>
</head>
<body>
<header class="site">
<strong>W-Pay developer docs</strong>
${NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join("\n")}
</header>
<main>
${body}
</main>
<footer>Built from repository Markdown with <code>pnpm docs:build</code>. Source of truth: <a href="https://github.com/Win-Pay/W-Pay">Win-Pay/W-Pay</a>.</footer>
</body>
</html>
`;
    fs.writeFileSync(path.join(outDir, page.output), html);
  }

  return { pages: [...pages.values()].map((page) => page.output), outDir };
}

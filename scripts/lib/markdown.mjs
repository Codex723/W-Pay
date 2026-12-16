/**
 * Dependency-free Markdown renderer for the in-repo developer documentation.
 * It intentionally supports the small subset of CommonMark used by the docs
 * (headings, paragraphs, lists, tables, blockquotes, fenced code and inline
 * links/code/emphasis). Raw HTML is always escaped.
 */

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function slugifyHeading(text) {
  const plain = text
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~]/g, "")
    .trim()
    .toLowerCase();
  const slug = plain
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || "section";
}

export function createSlugger() {
  const seen = new Map();
  return (text) => {
    const base = slugifyHeading(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

export function extractHeadings(markdown) {
  const headings = [];
  const slug = createSlugger();
  let inFence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      headings.push({ level: match[1].length, text: match[2], id: slug(match[2]) });
    }
  }
  return headings;
}

function renderInline(text, options) {
  const codeSpans = [];
  let escaped = text.replace(/`([^`\n]+)`/g, (_match, code) => {
    const index = codeSpans.length;
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${index}\u0000`;
  });
  escaped = escapeHtml(escaped);

  const rewrite = options?.rewriteUrl;
  escaped = escaped.replace(
    /(!?)\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
    (_match, bang, label, rawUrl) => {
      const url = bang ? rawUrl : rewrite ? rewrite(rawUrl, "link") : rawUrl;
      if (bang) {
        const src = rewrite ? rewrite(rawUrl, "image") : rawUrl;
        return `<img src="${src}" alt="${label}" />`;
      }
      return `<a href="${url}">${label}</a>`;
    },
  );
  escaped = escaped.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  escaped = escaped.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  escaped = escaped.replace(/\u0000CODE(\d+)\u0000/g, (_match, index) => codeSpans[Number(index)] ?? "");
  return escaped;
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line) {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function renderList(lines, start, options) {
  const first = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(lines[start]);
  const baseIndent = first[1].length;
  const ordered = /\d+\./.test(first[2]);
  const items = [];
  let index = start;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      const next = lines[index + 1];
      const nextMatch = next ? /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(next) : null;
      if (nextMatch && nextMatch[1].length >= baseIndent) {
        index += 1;
        continue;
      }
      break;
    }
    const match = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line);
    if (!match || match[1].length < baseIndent) break;
    if (match[1].length > baseIndent) {
      const nested = renderList(lines, index, options);
      if (items.length > 0 && nested.html) {
        items[items.length - 1].nested.push(nested.html);
      }
      index = nested.next;
      continue;
    }
    if (/\d+\./.test(match[2]) !== ordered) break;
    const item = { text: match[3], nested: [] };
    index += 1;
    while (index < lines.length) {
      const continuation = lines[index];
      if (!continuation.trim()) break;
      if (/^(\s*)([-*+]|\d+\.)\s+/.test(continuation)) break;
      if (/^#{1,6}\s/.test(continuation) || /^\s*```/.test(continuation)) break;
      if (/^\s+/.test(continuation) || item.text) {
        item.text += ` ${continuation.trim()}`;
        index += 1;
      } else {
        break;
      }
    }
    items.push(item);
  }

  const tag = ordered ? "ol" : "ul";
  const html = `<${tag}>${items
    .map((item) => `<li>${renderInline(item.text.trim(), options)}${item.nested.join("")}</li>`)
    .join("")}</${tag}>`;
  return { html, next: index };
}

export function renderMarkdown(markdown, options = {}) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const slug = createSlugger();
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = /^\s*```([^\s`]*)\s*$/.exec(line);
    if (fence) {
      const language = fence[1] ?? "";
      const code = [];
      index += 1;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      const className = language ? ` class="language-${escapeHtml(language)}"` : "";
      out.push(`<pre><code${className}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const id = slug(heading[2]);
      out.push(`<h${level} id="${id}">${renderInline(heading[2], options)}</h${level}>`);
      index += 1;
      continue;
    }

    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push("<hr />");
      index += 1;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quote = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) {
        quote.push(lines[index].replace(/^\s*>\s?/, ""));
        index += 1;
      }
      out.push(`<blockquote><p>${renderInline(quote.join(" "), options)}</p></blockquote>`);
      continue;
    }

    if (line.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const header = splitTableRow(line);
      index += 2;
      const rows = [];
      while (index < lines.length && lines[index].includes("|") && lines[index].trim()) {
        rows.push(splitTableRow(lines[index]));
        index += 1;
      }
      const head = header.map((cell) => `<th>${renderInline(cell, options)}</th>`).join("");
      const body = rows
        .map(
          (row) =>
            `<tr>${header
              .map((_cell, cellIndex) => `<td>${renderInline(row[cellIndex] ?? "", options)}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      out.push(`<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`);
      continue;
    }

    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const list = renderList(lines, index, options);
      out.push(list.html);
      index = list.next;
      continue;
    }

    const paragraph = [];
    while (index < lines.length) {
      const current = lines[index];
      if (
        !current.trim() ||
        /^\s*```/.test(current) ||
        /^#{1,6}\s/.test(current) ||
        /^\s*>/.test(current) ||
        /^\s*(?:[-*+]|\d+\.)\s+/.test(current) ||
        (current.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1]))
      ) {
        break;
      }
      paragraph.push(current.trim());
      index += 1;
    }
    if (paragraph.length > 0) {
      out.push(`<p>${renderInline(paragraph.join(" "), options)}</p>`);
    }
  }

  return out.join("\n");
}

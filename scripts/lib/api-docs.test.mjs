import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const docsDir = path.join(root, "docs");
const apiDocPath = path.join(docsDir, "API.md");
const apiDoc = fs.readFileSync(apiDocPath, "utf8");

function walk(dir, predicate, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, predicate, files);
    else if (predicate(full)) files.push(full);
  }
  return files;
}

function normalizeRoutePath(controller, segment) {
  const base = `/v1/${controller}`.replace(/\/+$/, "");
  const trimmed = segment.replace(/^\/+/, "");
  return trimmed ? `${base}/${trimmed}` : base;
}

function controllerRoutes() {
  const routes = new Map();
  const files = walk(
    path.join(root, "apps/api/src"),
    (file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.endsWith(".spec.ts"),
  );
  for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    let controller = null;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const controllerMatch = line.match(/^\s*@Controller\("([^"]+)"\)/);
      if (controllerMatch) {
        controller = controllerMatch[1];
        continue;
      }
      const methodMatch = line.match(/^\s*@(Get|Post|Put|Patch|Delete)\(([^)]*)\)/);
      if (!methodMatch || !controller) continue;
      const method = methodMatch[1].toUpperCase();
      const arg = methodMatch[2].trim();
      const pathMatch = arg.match(/^["']([^"']*)["']$/);
      const segment = pathMatch ? pathMatch[1] : "";
      const metaLines = [];
      for (let j = i - 1; j >= 0; j -= 1) {
        if (!/^\s*@/.test(lines[j])) break;
        metaLines.push(lines[j]);
      }
      const meta = metaLines.join("\n");
      const isPublic = /@Public\(\)/.test(meta);
      const roles = [];
      for (const roleMatch of meta.matchAll(/@Roles\(([^)]*)\)/g)) {
        for (const quoted of roleMatch[1].matchAll(/"([A-Z]+)"/g)) roles.push(quoted[1]);
      }
      const fullPath = normalizeRoutePath(controller, segment);
      routes.set(`${method} ${fullPath}`, { method, path: fullPath, isPublic, roles, file });
    }
  }
  return routes;
}

function documentedEndpoints() {
  const lines = apiDoc.split(/\r?\n/);
  const blocks = new Map();
  let current = null;
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trimStart().startsWith("```")) inFence = !inFence;
    if (inFence) {
      if (current) current.lines.push(line);
      continue;
    }
    const heading = line.match(/^#### `([A-Z]+) (\/v1\/[^`]+)`\s*$/);
    if (heading) {
      const key = `${heading[1]} ${heading[2]}`;
      assert.ok(!blocks.has(key), `duplicate endpoint heading: ${key}`);
      current = { lines: [] };
      blocks.set(key, current);
      continue;
    }
    if (/^#{2,4} /.test(line) || line === "---") {
      current = null;
      continue;
    }
    if (current) current.lines.push(line);
  }
  return new Map([...blocks].map(([key, block]) => [key, block.lines.join("\n")]));
}

function parseZodObjectSchemas() {
  const source = fs.readFileSync(path.join(root, "packages/types/src/index.ts"), "utf8");
  const schemas = new Map();
  const pattern = /export const (\w+Schema)\s*=\s*z\.object\(\{/g;
  for (const match of source.matchAll(pattern)) {
    const name = match[1];
    const openIndex = source.indexOf("{", match.index);
    let depth = 0;
    let closeIndex = -1;
    for (let i = openIndex; i < source.length; i += 1) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          closeIndex = i;
          break;
        }
      }
    }
    assert.ok(closeIndex > openIndex, `could not find closing brace for ${name}`);
    const body = source.slice(openIndex + 1, closeIndex);
    const entries = [];
    let start = 0;
    let paren = 0;
    let bracket = 0;
    let brace = 0;
    let quote = null;
    for (let i = 0; i < body.length; i += 1) {
      const ch = body[i];
      if (quote) {
        if (ch === quote && body[i - 1] !== "\\") quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(") paren += 1;
      else if (ch === ")") paren -= 1;
      else if (ch === "[") bracket += 1;
      else if (ch === "]") bracket -= 1;
      else if (ch === "{") brace += 1;
      else if (ch === "}") brace -= 1;
      else if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
        entries.push(body.slice(start, i));
        start = i + 1;
      }
    }
    entries.push(body.slice(start));
    const fields = [];
    for (const raw of entries) {
      const cleaned = raw
        .split(/\r?\n/)
        .map((line) => line.replace(/\/\/.*$/, ""))
        .join("\n")
        .trim();
      if (!cleaned) continue;
      const fieldMatch = cleaned.match(/^([A-Za-z_]\w*)\s*(?::|$)/);
      if (!fieldMatch) continue;
      const optional = /\.(optional|default)\(/.test(cleaned);
      fields.push({ name: fieldMatch[1], optional });
    }
    schemas.set(name, fields);
  }
  return schemas;
}

const routes = controllerRoutes();
const endpoints = documentedEndpoints();

test("documented endpoint headings cover every controller route exactly", () => {
  assert.ok(routes.size > 80, `expected many controller routes, found ${routes.size}`);
  const missing = [...routes.keys()].filter((key) => !endpoints.has(key));
  const extra = [...endpoints.keys()].filter((key) => !routes.has(key));
  assert.deepEqual(missing, [], `routes missing from docs/API.md: ${missing.join(", ")}`);
  assert.deepEqual(extra, [], `documented endpoints without a controller route: ${extra.join(", ")}`);
});

test("endpoint auth descriptions match @Public and @Roles decorators", () => {
  for (const [key, route] of routes) {
    const block = endpoints.get(key);
    const authMatch = block.match(/^- \*\*Auth:\*\* (.*)$/m);
    assert.ok(authMatch, `${key} is missing an Auth bullet`);
    const auth = authMatch[1];
    if (route.isPublic) {
      assert.match(auth, /^Public\b/, `${key} is @Public but docs say: ${auth}`);
    } else {
      assert.match(auth, /Required/, `${key} requires auth but docs say: ${auth}`);
      for (const role of route.roles) {
        assert.match(
          auth,
          new RegExp(`\\b${role}\\b`),
          `${key} requires ${role} but docs auth says: ${auth}`,
        );
      }
    }
  }
});

test("every endpoint has success and SDK reference bullets", () => {
  for (const [key, block] of endpoints) {
    assert.match(block, /^- \*\*Success:\*\*/m, `${key} is missing a Success bullet`);
    assert.match(block, /^- \*\*SDK:\*\*/m, `${key} is missing an SDK bullet`);
    assert.match(block, /^- \*\*Errors:\*\*/m, `${key} is missing an Errors bullet`);
  }
});

test("documented request fields cover every top-level @wpay/types schema field", () => {
  const schemas = parseZodObjectSchemas();
  let checked = 0;
  for (const [key, block] of endpoints) {
    const bodyLine = block.match(/^- \*\*Body:\*\* (.*)$/m)?.[1] ?? "";
    const schemaNames = [...bodyLine.matchAll(/\[`([A-Za-z0-9_]+Schema)`\]/g)].map((m) => m[1]);
    for (const schemaName of schemaNames) {
      const fields = schemas.get(schemaName);
      if (!fields) continue;
      checked += 1;
      for (const field of fields) {
        assert.ok(
          bodyLine.includes(`\`${field.name}\``),
          `${key} documents ${schemaName} without field \`${field.name}\``,
        );
      }
      for (const requiredField of fields.filter((field) => !field.optional)) {
        const pattern = new RegExp(`\`${requiredField.name}\` \\(required`);
        assert.match(
          bodyLine,
          pattern,
          `${key} must mark ${schemaName}.${requiredField.name} as required`,
        );
      }
    }
  }
  assert.ok(checked >= 15, `expected at least 15 schema-documented endpoints, checked ${checked}`);
});

test("known corrections match implemented behavior", () => {
  const register = endpoints.get("POST /v1/auth/register");
  assert.match(register, /USER` account only/);
  assert.match(register, /not a merchant/);
  assert.doesNotMatch(apiDoc, /Create a user \+ merchant/);

  const patchMerchant = endpoints.get("PATCH /v1/merchants/:id");
  for (const field of ["name", "settlementAddress", "website", "description"]) {
    assert.match(patchMerchant, new RegExp(`\`${field}\``));
  }
  assert.match(patchMerchant, /no `webhookUrl` field/);
  assert.match(patchMerchant, /feeBps` cannot be changed/);
  assert.doesNotMatch(apiDoc, /Update name, webhook URL/);

  assert.doesNotMatch(apiDoc, /signed\/base64-encoded `\(createdAt, id\)` tuples/);
  assert.match(apiDoc, /base64url encoding/);
  assert.match(apiDoc, /Win-Pay\/W-Pay#14/);

  assert.doesNotMatch(apiDoc, /\{ "error": \{/);
  assert.match(apiDoc, /x-request-id/);
  assert.match(apiDoc, /Idempotency-Key/);
});

test("all JSON examples parse and all curl examples pass bash syntax check", () => {
  const fencePattern = /```(\w+)\n([\s\S]*?)```/g;
  let jsonCount = 0;
  let bashCount = 0;
  for (const match of apiDoc.matchAll(fencePattern)) {
    const language = match[1];
    const content = match[2];
    if (language === "json") {
      jsonCount += 1;
      assert.doesNotThrow(
        () => JSON.parse(content),
        `invalid JSON example:\n${content}`,
      );
    } else if (language === "bash" || language === "sh") {
      bashCount += 1;
      assert.match(content, /\bcurl\b/, "bash example should contain a curl invocation");
      const checked = spawnSync("bash", ["-n"], { input: content, encoding: "utf8" });
      assert.equal(
        checked.status,
        0,
        `invalid bash/curl example: ${checked.stderr}\n${content}`,
      );
    }
  }
  assert.ok(jsonCount >= 6, `expected JSON examples, found ${jsonCount}`);
  assert.ok(bashCount >= 5, `expected bash examples, found ${bashCount}`);
});

test("relative markdown links resolve to files in the repository", () => {
  const withoutFences = apiDoc.replace(/```[\s\S]*?```/g, "");
  const withoutInlineCode = withoutFences.replace(/`[^`\n]*`/g, "");
  const linkPattern = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const broken = [];
  let checked = 0;
  for (const match of withoutInlineCode.matchAll(linkPattern)) {
    const target = match[1].split("#")[0];
    if (!target || /^(https?:|mailto:|\/)/.test(target)) continue;
    checked += 1;
    const resolved = path.resolve(docsDir, target);
    if (!fs.existsSync(resolved)) broken.push(`${target} -> ${resolved}`);
  }
  assert.ok(checked >= 15, `expected relative links, checked ${checked}`);
  assert.deepEqual(broken, [], `broken relative links: ${broken.join(", ")}`);
});

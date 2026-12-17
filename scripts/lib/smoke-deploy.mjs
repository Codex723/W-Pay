// Post-deploy checks that tell a current, ready API apart from a stale or
// half-rolled-out one. Protected routes are expected to refuse (401/403), so no
// credentials are needed: a 404 there means an old build is still serving.
export const CHECKS = [
  {
    name: "readiness",
    path: "/v1/health/ready",
    statuses: [200],
    body: (json) => json?.ready === true,
  },
  { name: "asset registry", path: "/v1/assets", statuses: [200] },
  {
    name: "settlement automation is protected",
    path: "/v1/admin/settlements/automation",
    statuses: [401, 403],
  },
];

const retryable = (status) => status === 0 || status === 429 || status >= 500;

async function probe(url, check, fetchImpl, timeoutMs) {
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    let ok = check.statuses.includes(response.status);
    if (ok && check.body) ok = check.body(await response.json().catch(() => null));
    return { status: response.status, ok };
  } catch {
    return { status: 0, ok: false };
  }
}

export async function smoke(
  baseUrl,
  { fetchImpl = fetch, attempts = 10, delayMs = 3000, timeoutMs = 10_000 } = {},
) {
  const base = String(baseUrl).replace(/\/+$/, "");
  const results = [];
  for (const check of CHECKS) {
    let outcome;
    for (let attempt = 1; ; attempt += 1) {
      outcome = await probe(`${base}${check.path}`, check, fetchImpl, timeoutMs);
      if (outcome.ok || attempt >= attempts || !retryable(outcome.status)) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs * attempt, 15_000)));
    }
    // Status codes only: response bodies stay out of the logs.
    results.push({ name: check.name, path: check.path, ...outcome });
  }
  return { ok: results.every((result) => result.ok), results };
}

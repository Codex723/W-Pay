import assert from "node:assert/strict";
import test from "node:test";
import { smoke } from "./smoke-deploy.mjs";

const current = {
  "/v1/health/ready": [200],
  "/v1/assets": [200],
  "/v1/admin/settlements/automation": [401],
};

// Each path answers with its statuses in order, repeating the last one.
function fakeApi(overrides = {}) {
  const routes = structuredClone({ ...current, ...overrides });
  return async (url) => {
    const statuses = routes[new URL(url).pathname];
    const status = statuses.length > 1 ? statuses.shift() : statuses[0];
    return new Response(JSON.stringify({ ready: status === 200 }), { status });
  };
}

const run = (overrides) =>
  smoke("https://api.example.test/", { fetchImpl: fakeApi(overrides), attempts: 3, delayMs: 0 });

test("a current, ready build passes", async () => {
  assert.equal((await run()).ok, true);
});

test("a stale build with missing routes fails", async () => {
  const report = await run({
    "/v1/assets": [404],
    "/v1/admin/settlements/automation": [404],
  });
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.results.filter((result) => !result.ok).map((result) => result.status),
    [404, 404],
  );
});

test("readiness 503 fails after the retries run out", async () => {
  const report = await run({ "/v1/health/ready": [503] });
  assert.equal(report.ok, false);
  assert.equal(report.results[0].status, 503);
});

test("a transient startup error is retried", async () => {
  assert.equal((await run({ "/v1/health/ready": [503, 200] })).ok, true);
});

/**
 * Isolated rate-limit contract check.
 *
 * Drives a dedicated API instance configured with a small quota and short
 * window (RATE_LIMIT_PER_MINUTE=4, RATE_LIMIT_WINDOW_MS=4000, TRUST_PROXY=1):
 *   1. sends `limit` requests from one forwarded client IP and expects 200s;
 *   2. sends two more and expects 429 RATE_LIMITED with Retry-After;
 *   3. confirms another client IP is unaffected;
 *   4. waits out Retry-After and confirms the first IP recovers.
 *
 * Run against the rate-limit instance only:
 *   k6 run -e BASE_URL=http://127.0.0.1:4001 \
 *     -e RATE_LIMIT_REQUESTS=4 -e RATE_LIMIT_WINDOW_MS=4000 \
 *     loadtest/rate-limit.k6.js
 */
import http from "k6/http";
import { check, sleep } from "k6";
import { Rate } from "k6/metrics";
import { summaryHandler } from "./lib/summary.js";

const baseUrl = (__ENV.BASE_URL || "http://127.0.0.1:4001").replace(/\/$/, "");
const limit = Number(__ENV.RATE_LIMIT_REQUESTS || 4);
const windowMs = Number(__ENV.RATE_LIMIT_WINDOW_MS || 4000);
const ipSeed = Number(__ENV.RATE_LIMIT_IP_OCTET || (100 + (Date.now() % 100)));
const clientIp = __ENV.RATE_LIMIT_IP || `198.51.100.${ipSeed}`;
const otherIp = __ENV.RATE_LIMIT_OTHER_IP || `198.51.101.${ipSeed}`;

const allowedOk = new Rate("rate_limit_allowed_ok");
const throttledOk = new Rate("rate_limit_429_ok");
const retryAfterOk = new Rate("rate_limit_retry_after_ok");
const isolationOk = new Rate("rate_limit_isolation_ok");
const recoveryOk = new Rate("rate_limit_recovery_ok");

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: {
    checks: ["rate==1"],
    rate_limit_allowed_ok: ["rate==1"],
    rate_limit_429_ok: ["rate==1"],
    rate_limit_retry_after_ok: ["rate==1"],
    rate_limit_isolation_ok: ["rate==1"],
    rate_limit_recovery_ok: ["rate==1"],
    "http_req_duration{name:rate_limit_allowed}": ["p(95)<500"],
    "http_req_duration{name:rate_limit_throttled}": ["p(95)<500"],
    "http_req_duration{name:rate_limit_other_ip}": ["p(95)<500"],
    "http_req_duration{name:rate_limit_recovery}": ["p(95)<500"],
    "http_req_failed{name:rate_limit_allowed}": ["rate<0.01"],
  },
};

function request(ip, tag) {
  return http.get(`${baseUrl}/v1/health`, {
    headers: { "x-forwarded-for": ip },
    tags: { name: tag },
  });
}

export default function rateLimitScenario() {
  for (let index = 0; index < limit; index += 1) {
    const response = request(clientIp, "rate_limit_allowed");
    const ok = check(response, {
      [`allowed request ${index + 1}/${limit} is 200`]: (r) => r.status === 200,
    });
    allowedOk.add(ok);
  }

  let retryAfter = 1;
  for (let index = 0; index < 2; index += 1) {
    const response = request(clientIp, "rate_limit_throttled");
    const header = response.headers["Retry-After"] ?? response.headers["retry-after"];
    const parsed = Number.parseInt(String(header ?? ""), 10);
    const ok = check(response, {
      [`throttled request ${index + 1} is 429`]: (r) => r.status === 429,
      "429 body code is RATE_LIMITED": (r) => r.json("code") === "RATE_LIMITED",
      "Retry-After header is a positive integer": () => Number.isInteger(parsed) && parsed >= 1,
    });
    throttledOk.add(ok);
    const retryOk = check(parsed, {
      "Retry-After fits inside the configured window": (value) =>
        Number.isInteger(value) && value >= 1 && value <= Math.ceil(windowMs / 1000) + 1,
    });
    retryAfterOk.add(retryOk);
    if (Number.isInteger(parsed) && parsed > 0) retryAfter = parsed;
  }

  const other = request(otherIp, "rate_limit_other_ip");
  const isolated = check(other, {
    "unrelated client IP is still allowed": (r) => r.status === 200,
  });
  isolationOk.add(isolated);

  // Leave the window boundary safely behind us before checking recovery.
  sleep(retryAfter + 0.5);
  const recovered = request(clientIp, "rate_limit_recovery");
  const recovery = check(recovered, {
    "same client IP recovers after Retry-After": (r) => r.status === 200,
  });
  recoveryOk.add(recovery);
}

const k6HandleSummary = summaryHandler("rate-limit", "/tmp/wpay-rate-limit-summary.json");
export function handleSummary(data) {
  return k6HandleSummary(data);
}

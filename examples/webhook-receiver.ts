/**
 * Minimal W-Pay webhook receiver.
 *
 * - verifies x-wpay-signature over "<x-wpay-timestamp>.<raw body>"
 * - rejects stale timestamps (default tolerance 300 seconds)
 * - returns 2xx quickly; non-2xx responses are retried by W-Pay with backoff
 * - treats repeated delivery ids as duplicates (use durable storage in production)
 */
import { createServer } from "node:http";
import { verifyWebhook } from "@wpay/shared";
import { requireEnv } from "./config";

const port = Number(process.env.PORT ?? "4242");
const path = process.env.WEBHOOK_PATH ?? "/webhooks/wpay";
const secret = requireEnv("WPAY_WEBHOOK_SECRET");

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function send(response: import("node:http").ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const processed = new Set<string>();

const server = createServer(async (request, response) => {
  if (request.method !== "POST" || request.url?.split("?")[0] !== path) {
    send(response, 404, { error: "not found" });
    return;
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > 1_000_000) {
      send(response, 413, { error: "payload too large" });
      return;
    }
    chunks.push(buffer);
  }
  const body = Buffer.concat(chunks).toString("utf8");
  const signature = header(request.headers["x-wpay-signature"]);
  const timestamp = header(request.headers["x-wpay-timestamp"]);
  if (!signature || !timestamp) {
    send(response, 400, { error: "missing signature headers" });
    return;
  }
  const valid = await verifyWebhook({ body, secret, signature, timestamp });
  if (!valid) {
    send(response, 400, { error: "invalid signature or stale timestamp" });
    return;
  }

  let event: { id?: unknown; event?: unknown; data?: unknown };
  try {
    event = JSON.parse(body) as { id?: unknown; event?: unknown; data?: unknown };
  } catch {
    send(response, 400, { error: "invalid json" });
    return;
  }
  if (typeof event.id !== "string") {
    send(response, 400, { error: "missing event id" });
    return;
  }
  if (processed.has(event.id)) {
    send(response, 200, { received: true, duplicate: true });
    return;
  }
  processed.add(event.id);
  if (processed.size > 5_000) {
    const oldest = processed.values().next().value;
    if (typeof oldest === "string") processed.delete(oldest);
  }

  console.log(
    `[wpay-webhook] ${String(event.event ?? "unknown")} id=${event.id} data=${JSON.stringify(event.data)}`,
  );
  send(response, 200, { received: true });
});

server.listen(port, () => {
  console.log(`Webhook receiver listening on http://localhost:${port}${path}`);
  console.log("Point a W-Pay webhook endpoint at a public HTTPS URL that forwards here.");
});

function shutdown(): void {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

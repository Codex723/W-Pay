#!/usr/bin/env node
/**
 * Local webhook receiver for load tests. Records deliveries and always answers
 * 200 so the API worker can drain its queue. Supports /__reset and /stats.
 */
"use strict";

const http = require("node:http");

const PORT = Number(process.env.WEBHOOK_SINK_PORT ?? 4300);
let received = 0;
let signatures = 0;
let events = [];

function writeJson(response, status, value) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

const server = http.createServer((request, response) => {
  const url = request.url ?? "/";
  if (request.method === "GET" && (url === "/health" || url === "/")) {
    writeJson(response, 200, { ok: true, received, events: events.length });
    return;
  }
  if (request.method === "GET" && url === "/stats") {
    writeJson(response, 200, {
      received,
      signaturesPresent: signatures,
      events,
      last: events.at(-1) ?? null,
    });
    return;
  }
  if (request.method === "POST" && url === "/__reset") {
    received = 0;
    signatures = 0;
    events = [];
    writeJson(response, 200, { ok: true });
    return;
  }
  if (request.method !== "POST") {
    response.writeHead(405).end();
    return;
  }
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    received += 1;
    const signature = request.headers["x-wpay-signature"];
    const timestamp = request.headers["x-wpay-timestamp"];
    if (signature) signatures += 1;
    let body = null;
    let parseError = null;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (error) {
      parseError = error instanceof Error ? error.message : String(error);
    }
    const record = {
      receivedAt: new Date().toISOString(),
      event: body?.event ?? null,
      id: body?.id ?? null,
      data: body?.data ?? null,
      signature: signature ? String(signature).slice(0, 24) : null,
      timestamp: timestamp ? String(timestamp) : null,
      parseError,
    };
    if (events.length < 1000) events.push(record);
    writeJson(response, 200, { ok: true, received });
  });
});

if (require.main === module) {
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`[webhook-sink] listening on http://127.0.0.1:${PORT}/hook`);
  });
}

module.exports = { server };

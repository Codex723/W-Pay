import "reflect-metadata";
import { createServer } from "node:http";
import { Logger, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CoreModule } from "./app.module";
import { MaintenanceModule, MaintenanceService } from "./maintenance";

@Module({ imports: [CoreModule, MaintenanceModule] })
class WorkerModule {}

/**
 * Resident background worker. Runs the same pass as the maintenance endpoint
 * (webhooks, invoice expiry, indexer, settlement) in a sustained loop, so
 * background work does not depend on a request or an external schedule.
 */
async function bootstrap(): Promise<void> {
  // The loop below drains webhooks, so the service's own timer stays off.
  process.env.WEBHOOK_WORKER = "off";

  const logger = new Logger("worker");
  const intervalMs = Number(process.env.WORKER_INTERVAL_MS ?? 15_000);
  const port = Number(process.env.WORKER_PORT ?? 4200);
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const maintenance = app.get(MaintenanceService);

  let passes = 0;
  let failures = 0;
  let lastRunAt = Date.now();
  let stopping = false;
  let wake = (): void => {};

  const server = createServer((request, response) => {
    if (request.url === "/health") {
      const healthy = Date.now() - lastRunAt < Math.max(intervalMs * 3, 300_000);
      response.writeHead(healthy ? 200 : 503, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: healthy ? "ok" : "stalled", passes, failures }));
      return;
    }
    if (request.url === "/metrics") {
      response.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
      response.end(
        [
          "# TYPE wpay_worker_up gauge",
          "wpay_worker_up 1",
          "# TYPE wpay_worker_passes_total counter",
          `wpay_worker_passes_total ${passes}`,
          "# TYPE wpay_worker_failures_total counter",
          `wpay_worker_failures_total ${failures}`,
          "# TYPE wpay_worker_last_run_timestamp_seconds gauge",
          `wpay_worker_last_run_timestamp_seconds ${Math.floor(lastRunAt / 1000)}`,
          "",
        ].join("\n"),
      );
      return;
    }
    response.writeHead(404).end();
  });
  server.listen(port);
  logger.log(`worker running every ${intervalMs}ms, health and metrics on port ${port}`);

  // Finish the pass in flight, then exit.
  const stop = (): void => {
    stopping = true;
    wake();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);

  while (!stopping) {
    try {
      const result = await maintenance.run();
      if (!result.ok) failures += 1;
    } catch (error) {
      failures += 1;
      logger.error(error instanceof Error ? error.message : String(error));
    }
    passes += 1;
    lastRunAt = Date.now();
    if (stopping) break;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, intervalMs);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  server.close();
  await app.close();
}

void bootstrap();

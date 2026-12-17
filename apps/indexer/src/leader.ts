import { PrismaClient } from "@wpay/database";

/** Two-key advisory lock reserved for the indexer role. */
const LOCK_NAMESPACE = 0x7770;
const LOCK_KEY = 1;

/**
 * Single-leader guard backed by a Postgres session advisory lock. The lock
 * lives on its own one-connection client, so a crashed holder frees it when
 * its session closes. Needs a direct or session-mode connection: a
 * transaction-mode pooler does not keep session locks.
 */
export class LeaderLock {
  private readonly client: PrismaClient;

  constructor(databaseUrl: string) {
    const url = new URL(databaseUrl);
    url.searchParams.set("connection_limit", "1");
    this.client = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  }

  /** True when this session holds the lock, taking it first if it is free. */
  async acquire(): Promise<boolean> {
    // Checked against pg_locks so a reconnect cannot leave a stale "leader".
    const [row] = await this.client.$queryRaw<{ leader: boolean }[]>`
      SELECT CASE
        WHEN EXISTS (
          SELECT 1 FROM pg_locks
          WHERE locktype = 'advisory' AND granted AND pid = pg_backend_pid()
            AND classid = ${LOCK_NAMESPACE}::int::oid AND objid = ${LOCK_KEY}::int::oid
            AND objsubid = 2
        ) THEN true
        ELSE pg_try_advisory_lock(${LOCK_NAMESPACE}::int, ${LOCK_KEY}::int)
      END AS leader`;
    return row?.leader === true;
  }

  /** Closing the session releases the lock. */
  async release(): Promise<void> {
    await this.client.$disconnect();
  }
}

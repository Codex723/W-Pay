# Testing

## Contract tests

```bash
pnpm contracts:test
```

157 tests across 18 test binaries run on the Soroban test host: 155 behaviour
tests plus two `WPAY_BENCH` resource tests (payment creation and a 20-entry
settlement execution). They cover access control, pause behaviour, state
transitions, fee math, overflow, nested auth, unknown records, boundary
amounts/lengths and cross-contract calls. The PaymentRouter, RefundManager and
MerchantRegistry suites include regression cases for unauthorized admin setters,
refund decisions from a rotated settlement wallet, duplicate/terminal
transitions, fee/name/memo limits and non-positive refund requests.
Snapshot files under `test_snapshots/` record ledger/auth intersections for key
scenarios.

Run the benchmarks and show their output with:

```bash
cargo test --manifest-path packages/contracts/Cargo.toml -- --nocapture \
  payment_resource_usage settlement_resource_usage
```

Known pitfall: `mock_all_auths()` does not satisfy nested auth when a
non-root contract authorizes the outer call. Refund tests therefore authorize
with the merchant settlement address explicitly.

Integration tests (`packages/contracts/integration-tests`) run as part of the
same `cargo test` invocation. `packages/contracts/event-fixtures` generates the
checked-in Soroban event snapshots consumed by the indexer decoder tests:

```bash
pnpm contracts:fixtures        # regenerate apps/indexer/fixtures/contract-events.json
pnpm contracts:fixtures:check  # verify checked-in fixtures match contract emits
```

The fixture test fails when the contracts emit a different topic/value layout;
the indexer fixture tests fail when the decoder or projection expectations no
longer match the generated events.

## TypeScript tests

```bash
pnpm test
```

291 tests pass and 2 are skipped, across seven packages:

| Package | Tests | Focus |
| --- | --- | --- |
| `@wpay/api` | 206 | Access rules, API keys, cookie/CSRF session refresh with rotation and reuse revocation, production config fail-closed checks, validation, error envelope, rate-limit stores, webhook signature/retry/DLQ and concurrent claim, URL guard, settlement batches, memo-bound payment/invoice verification, merchant fee/ownership enforcement, settlement executor open/add/close/execute, resume, budget and mismatch paths, automatic settlement claiming/backoff/reconciliation, indexer replay/consistency endpoints, plus real-Postgres integration flows for payments, refunds, subscriptions, settlements, indexer operations and webhooks |
| `@wpay/indexer` | 42 | Contract-generated event-fixture decoding and drift coverage, event decoding, projections for every domain, terminal-state protection on replay, duplicate-event scoping, replay resume semantics, `jsonSafe`, token hashing, checkpoints, durable/expired cursors, dead-letter retry/recovery, bounded historical replay, consistency invariants |
| `@wpay/sdk` | 15 | HTTP client (credentials included, CSRF header, no refresh token in body, GET query never sent as a body), automatic refresh retry, call builders (including settlement windows), Soroban gateway, wallet signers |
| `@wpay/hooks` | 9 | Freighter network passphrase/name matching and refusal to sign on a mismatched network |
| `@wpay/shared` | 10 | Cursor encoding, webhook HMAC/verification, wallet messages, error mapping |
| `@wpay/e2e` | 10 (+2 skipped) | Env-name mapping vs `.env.example`, fee/amount parity, call construction, wallet message, webhook tamper tests; live-API tests skip unless `WPAY_E2E_API_URL` is set |
| `@wpay/database` | 4 | Cursor paging, bigint serialization, migration helpers; dedicated forward-migration suite via `pnpm test:migrations` |

Without `DATABASE_URL`, the Postgres-backed files report as skipped rather than
failing. To execute them all:

```bash
DATABASE_URL=postgresql://wpay:wpay@localhost:5432/wpay?schema=public \
JWT_SECRET=test-secret-that-is-long-enough-for-validation \
RATE_LIMIT_PER_MINUTE=100000 \
pnpm test
```

Integration tests create their own users, merchants and invoices and clean up
afterwards. They require a reachable Postgres and run real transactions and
rollbacks.

Leave `REDIS_URL` unset unless a live Redis is reachable. A configured but
unreachable Redis is handled correctly in production (the rate limiter degrades
to in-process counters), but `/health` then reports `degraded` and readiness
returns 503 by design, so the health assertion that expects `ok` only passes
when the dependency is actually up.

### Forward-migration regression tests

```bash
pnpm test:migrations
```

The suite in `packages/database/src/migrations.integration.test.ts` applies every
Prisma migration to a freshly populated database and verifies that existing
rows, relationships, defaults, indexes, and constraints survive:

1. `0001_init` is applied to a new scratch database and representative rows are
   seeded into all 18 baseline tables.
2. `0002_blockchain_links` through `0009_payment_links` are copied and deployed
   one at a time with `prisma migrate deploy` through a temporary migrations
   directory. After each step the test compares a stored baseline snapshot and
   checks the migration's new columns, defaults, indexes, foreign keys, unique
   constraints, nullability, and cascade/set-null behavior. This covers
   contract links, text event indexes, dead-letter rows, settlement batches and
   automation columns, refresh-token families, indexer cursors, and payment
   links.
3. `prisma migrate diff --from-migrations ... --to-schema-datamodel ... --exit-code`
   must report no schema drift, and a deliberately modified model must make the
   same command fail.
4. Negative tests alter a seeded `Payment` amount and delete a seeded
   `Notification`, proving the preservation check fails and names the changed
   table. Failures are prefixed with `[<migration>] <assertion> failed` so the
   broken migration and invariant are immediately visible.

The runner uses no production credentials. When
`MIGRATION_TEST_DATABASE_URL` is set it uses that disposable server; otherwise it
reuses `DATABASE_URL` only when its host is localhost (as in CI), or starts a
temporary `postgres:16-alpine` Docker container on a random loopback port and
removes it when finished. The test creates and drops its own
`wpay_mig_*`/`wpay_mig_shadow_*` databases per run, so it requires a role with
`CREATEDB`. The CI `javascript` job runs `pnpm test:migrations` after Prisma
generate/migrate with a 10-minute step timeout.

#### Adding a migration

1. Add `packages/database/prisma/migrations/<number>_<name>/migration.sql`.
2. Add the directory name to `MIGRATIONS` in
   `packages/database/src/migrations.integration.test.ts`. `beforeAll` fails
   with an explicit reminder when a migration directory is missing from that
   list.
3. Add an `it(...)` stage that calls `applyMigration(stage)` and asserts the
   new behavior with the existing helpers: `assertBaselinePreserved`,
   `assertColumn`, `assertIndexes`, `assertForeignKey`, and `expectRejected`.
   Seed or update temp rows inside the stage for new tables/columns; keep
   0001 seed rows covering every pre-existing entity and adjust
   `BASELINE_TABLES` only if a baseline column changes as part of an
   intentional migration.
4. Run `pnpm test:migrations` locally before opening the PR. The drift check
   also fails if `schema.prisma` and migrations disagree.

#### Operator validation on a populated backup copy

Before applying a migration to production, restore the latest verified backup
(or a sanitized snapshot) into an isolated scratch Postgres instance and
validate the same forward path there:

1. Record baseline counts and money invariants on the restored copy before
   migrating (for example `SELECT COUNT(*), COALESCE(SUM("amount"), 0) FROM
   "Payment"` and equivalent checks for `Invoice`, `Refund`, `Escrow`,
   `SettlementWindow`, and `SettlementEntry`).
2. Run `pnpm test:migrations` first to prove the repository's full migration
   chain and schema drift check pass on a clean database.
3. Apply migrations to the restored copy with
   `DATABASE_URL='postgresql://...' pnpm db:migrate`, then re-run the same
   counts/sums and confirm existing rows are unchanged, new columns have their
   documented defaults, and `_prisma_migrations` lists the expected applied
   migrations. Re-run `pnpm db:migrate` once to confirm it is idempotent.
4. Exercise the application's read-only health/consistency checks against the
   migrated copy, then discard the scratch instance. Never use the production
   connection string for this validation and take a fresh backup immediately
   before applying the migration to production.

### Coverage

```bash
DATABASE_URL=... JWT_SECRET=... pnpm --filter @wpay/api test:coverage
```

Measured 2026-11-30 on the current checkout: **88.16% statements**, 72.2%
branches, 92.57% functions. The settlement executor is 90.42% statements after
adding parser and execute-path tests. The 80% overall / 90% money-path targets
are enforced by review, not by a coverage threshold in CI.

### Playwright browser flow

```bash
pnpm exec playwright install --with-deps chromium firefox webkit
pnpm test:browser
```

Ninety tests run in twenty projects: four apps × five browser profiles. Every
project runs against a production build produced once per run by
`tests/playwright/prepare.mjs`; the Next apps are served with `next start` and
the mobile PWA with `vite preview`.

Browser support matrix:

| Profile | Engine | Viewport / device |
| --- | --- | --- |
| `chromium-desktop` | Chromium | Playwright `Desktop Chrome` |
| `firefox-desktop` | Firefox | Playwright `Desktop Firefox` |
| `webkit-desktop` | WebKit | Playwright `Desktop Safari` |
| `chromium-mobile-360` | Chromium | Pixel 7 UA/touch/DPR, pinned to 360×800 CSS px |
| `webkit-mobile-360` | WebKit | iPhone 13 UA/touch/DPR, pinned to 360×800 CSS px |

App coverage (each test runs on all five profiles):

- **checkout** (8 tests, 40 runs): the customer app with a mocked Freighter
  provider and mocked API routes. Covers a missing wallet, merchant details and
  fee split, QR rendering, mocked connect/sign/submit with a single submission
  and receipt/Explorer link, failed submission without marking the invoice
  paid, retry after `FAILED`→`SUCCESS`, payment-link redemption into a payable
  invoice, and the separate `/landing` page.
- **merchant** (3 tests, 15 runs): signs in and shows merchant status/fee/registry
  plus API-backed analytics and payments; rejected sign-in error; navigates all
  eight sections, creates an invoice, and exercises primary controls and table
  scroll regions.
- **admin** (3 tests, 15 runs): signs in, shows health and indexer failure
  counts, resolves indexer events and action controls; refuses a `USER`
  account; navigates every operator section including audit, indexer, treasury
  and settlement forms.
- **mobile PWA** (4 tests, 20 runs): invoice lookup and copy at 360px with long
  memo wrapping, async clipboard rejection falling back to `execCommand`,
  lookup error and recovery, and manifest/icon metadata served from the built
  Vite bundle.

Shared assertions in `tests/playwright/helpers.ts` enforce:

- No document-level horizontal overflow (1px tolerance) after each primary view.
- Primary buttons, inputs, tabs and links are at least 44px tall/wide, visible,
  and fully inside the viewport without clipping.
- Every dashboard table is wrapped in a focusable `role="region"` horizontal
  scroll container (`tabindex="0"`, `aria-label` ending in “table”) with
  `overflow-x: auto` or `scroll`.
- Mobile inputs use 16px text to avoid iOS Safari focus zoom; reduced-motion
  emulation disables animation-dependent waits so tests do not flake on
  transitions.

Failure diagnostics: traces use `retain-on-failure`, screenshots use
`only-on-failure`, and CI uploads `playwright-report/` plus `test-results/` on
failure. The CI `browser` job installs all three engines, has a 25-minute
timeout, and runs the same 90-test matrix.

Measured 2026-12-16: **90 passed (5.6 min)** on Playwright 1.65 with one worker
and all three engines installed. Cross-browser findings fixed during coverage:

- WebKit upgraded localhost assets to HTTPS when the production CSP included
  `upgrade-insecure-requests`; the middleware now only emits that directive for
  HTTPS requests (`x-forwarded-proto: https` or an HTTPS request URL). Without
  this, WebKit loaded the HTML shell but no CSS/JS, producing short controls and
  non-hydrating dashboards.
- Long transaction hashes in checkout alerts and receipts overflowed at 360px;
  `.wp-alert` and receipt values now wrap anywhere.
- Dashboard tables, controls, navigation and long invoice/memo text were adapted
  for 360px widths; tables scroll inside accessible wrappers rather than
  overflowing the page, and primary controls meet the 44px touch target.

Exclusions and follow-ups:

- Real Freighter extension signing remains an opt-in Chromium-only run
  (`pnpm test:e2e:freighter`); this matrix mocks the provider and API.
- Firefox Android is not emulated; mobile coverage uses Chromium (Pixel 7) and
  WebKit (iPhone 13) profiles at 360px. Desktop Edge is covered by the Chromium
  engine, and Safari on macOS is approximated by Playwright WebKit on Linux.
- No native wallet apps, mainnet transactions, camera QR scanning, pixel
  snapshots, PWA install prompts, service-worker/offline behavior or real-device
  network conditions are covered. The PWA test verifies the built manifest,
  icons and 360px responsive behavior, not installability on a physical device.
- A real-device smoke pass on iOS Safari and Android Chrome is a recommended
  follow-up before a release that changes wallet or mobile checkout UX.

## Soroban resource measurements

Local metering uses the test host's cost estimate, so the numbers are
reproducible without network access:

```bash
cargo test --manifest-path packages/contracts/Cargo.toml -- --nocapture \
  payment_resource_usage settlement_resource_usage
```

Measured 2026-11-12:

| Operation | CPU instructions | Memory bytes | Read entries / bytes | Write entries / bytes | Event bytes | Resource fee (stroops) |
| --- | --- | --- | --- | --- | --- | --- |
| `payment.create` | 38,015 | 7,538 | 0 / 0 | 0 / 0 | 0 | 27 |
| `settlement.execute` (20 entries) | 4,200,606 | 753,222 | 1 / 92 | 24 / 7,420 | 4,872 | 24,780,075 (incl. 24,647,887 rent) |

The test-host fee is a local estimate; it is not the network charge. Note the
rent component of the 20-entry settlement: a 50-entry batch exceeded the test
host's budget in `auth.rs`, which is why the API caps batches at 20 entries.

Real Testnet numbers, including transaction size and network simulation:

```bash
pnpm measure:testnet
```

The script reads `deployments/testnet.json` and `deployments/testnet-e2e.json`,
verifies the recorded payment over RPC/Horizon, then simulates a fresh
`create_payment` with the public payer account. It loads no secret, signs
nothing and submits nothing. Measured 2026-11-12:

| Measurement | Value |
| --- | --- |
| Recorded payment fee charged | 82,589 stroops |
| Recorded payment envelope / result / meta | 1,896 / 64 / 8,036 bytes |
| Simulated `create_payment` CPU | 2,419,372 instructions |
| Simulated disk read / write | 372 / 1,532 bytes |
| Simulated minimum resource fee | 83,770 stroops |
| Unsigned / assembled envelope | 308 / 1,840 bytes |
| Assembled transaction fee field | 83,870 stroops |

The fee difference between the recorded transaction and the simulation reflects
different ledger state (footprint and auth entries), not a fixed price. Re-run
the script to refresh the values.

## Testnet end-to-end

```bash
node scripts/deploy-testnet.cjs    # idempotent; verifies/creates the 16 contracts
node scripts/e2e-testnet.cjs       # idempotent; settles payment 1 or verifies it
```

The E2E script deploys a Stellar Asset Contract, creates trustlines through
Horizon, mints test tokens, initializes FeeManager/MerchantRegistry/PaymentRouter,
registers and approves a merchant, and submits `create_payment`. It asserts
transaction `SUCCESS`, `get_payment` status `Settled`, exact treasury/merchant
balances, and the `payment` event contents. Results are recorded in
`deployments/testnet-e2e.json`; re-running verifies the recorded payment instead
of creating a second one.

The isolated invoice suite is separate from the 16-contract record:

```bash
DEPLOYMENTS_FILE=deployments/testnet-invoice-deployments.json \
SECRET_FILE=.env.testnet-invoice.local \
CONTRACTS=feeManager,merchantRegistry,paymentRouter,invoiceManager,settlementManager \
node scripts/deploy-testnet.cjs

NODE_PATH=packages/sdk/node_modules node scripts/e2e-invoice-testnet.cjs
```

It deploys five contracts, creates a test SAC, registers and approves a
merchant, creates invoice `2`, pays it, and verifies the `invoice`, `payment`
and `paid` events plus exactly equal balance deltas. It then exercises two
settlement windows, an underfunded simulation rejection and a duplicate
execution rejection. Results are in
`deployments/testnet-invoice-e2e.json`. Negative cases and their limitations are
listed in [TESTNET_VERIFICATION.md](TESTNET_VERIFICATION.md#negative-tests-2026-11-22).

The same events were replayed into a scratch Postgres database and processed by
the real API indexer and settlement worker in `execute` mode. That run created
and executed automation window `4` with four `SUCCESS` Soroban transactions,
resolved four expected dead letters through the operator endpoint, and a stable
second pass inserted nothing and created no duplicate. The record is
`deployments/testnet-invoice-automation.json`. This was a supervised local API
process against Testnet, not the hosted Vercel deployment.

This is Testnet only. It is not a mainnet test and does not constitute an audit.
The payment was signed by generated keypairs through the SDK, not by the real
Freighter extension.

## Load test

```bash
# API running with a high RATE_LIMIT_PER_MINUTE
NODE_PATH=apps/api/node_modules node loadtest/seed.cjs > /tmp/k6.env
k6 run -e BASE_URL=http://127.0.0.1:4000 \
  -e EMAIL=... -e PASSWORD=... -e INVOICE=... loadtest/wpay.k6.js
```

`loadtest/wpay.k6.js` runs read traffic (health + public invoice lookup) and a
separate 1 login/second scenario, so bcrypt CPU use does not distort read
latency. Thresholds: failed requests <1%, health p95 <500 ms, invoice lookup
p95 <600 ms, login p95 <2.5 s, checks >99%. The `loadtest` job in
`.github/workflows/ci.yml` seeds data against a service Postgres and fails the
build on threshold breach.

## Backup and restore drill

```bash
POSTGRES_PASSWORD=... pnpm db:backup
POSTGRES_PASSWORD=... pnpm db:restore-drill
```

`scripts/db-restore-drill.sh` validates the `.sha256` sidecar (or
`EXPECTED_SHA256`), checks the archive TOC when `pg_restore` is installed (and
warns when only the Docker fallback is available), creates a scratch database,
restores the dump, compares row counts for every public table dynamically and
compares the applied `_prisma_migrations` set, then always drops the scratch
database. A clean local run on 2026-11-22 against the stable test database
restored all 21 public tables plus `_prisma_migrations`, matched all eight
applied migrations, and passed after AES-256 passphrase decryption. The backup
ciphertext SHA-256 was `c30370a3726d98d260fb91a1125a3e2197256383ccd59b9b2a4928c8f9ce5eda`.
The local run still skipped TOC validation because `pg_restore` is not installed;
the workflow verify job performs it.
`.github/workflows/backup.yml` runs a daily production dump, fails preflight
unless `DATABASE_URL` and `BACKUP_GPG_PASSPHRASE` are configured as `production`
environment secrets, restores the encrypted dump into an ephemeral Postgres and
compares every row count and the exact applied migration set with the manifests
captured at dump time; its verify job runs `pg_restore --list`. The
`restore-drill` job is independent of production and exercises the scripts
against a migrated/seeded database. A `notify-failure` job opens or updates one
`Scheduled database backup failed` issue with job results and the required
secret names, never their values. For manual copies, `BACKUP_GPG_RECIPIENT`
(public-key) or `BACKUP_GPG_PASSPHRASE` (symmetric AES-256) is supported;
`scripts/db-backup.sh` writes `<dump>.gpg`, deletes the plaintext and writes a
ciphertext `.sha256`. The drill decrypts either form. Encrypted round-trip and
retention pruning were verified locally on 2026-11-22.
The production backup/verify jobs have not run because `DATABASE_URL` and
`BACKUP_GPG_PASSPHRASE` are absent from the production environment. The last
scheduled run (`45008774752`, commit `9f0fd10`) failed at preflight with
`DATABASE_URL secret is not configured`. The independent `restore-drill` job
runs against an ephemeral Postgres, but the hardened workflow (mandatory
encryption, migration-set comparison, failure issue) has not run on GitHub yet.
A local drill is not a production backup.

## Build and type checks

```bash
pnpm typecheck
pnpm build
pnpm lint
```

`pnpm build` builds API, indexer, the three Next apps, the mobile PWA and the
extension. `@stellar/stellar-sdk` is pinned to 16.4.1 across the workspace.

Environment for all commands:

```bash
export DATABASE_URL="postgresql://wpay:wpay@localhost:5432/wpay?schema=public"
export JWT_SECRET="test-secret-that-is-long-enough-for-validation"
export REDIS_URL="redis://localhost:6379"   # optional; falls back to in-memory
```

## Manual smoke test with Testnet contracts

1. Start Postgres and Redis, run migrations and seed.
2. Export the `CONTRACT_*_ID` values from `deployments/testnet.json`.
3. `pnpm dev`.
4. `GET /v1/health` → `database: "up"`, `soroban: "up"`, contract flags.
5. Create a merchant and invoice, look it up in checkout, pay it on Testnet, then
   `POST /v1/invoices/public/:number/confirm` with the transaction hash.
6. The invoice becomes `PAID` and the payment `SETTLED` only after the API
   verifies the on-chain transaction. A bogus hash or mismatched amount returns
   `400` and leaves the invoice `OPEN`.

## Docker and infrastructure checks

```bash
JWT_SECRET=... docker compose config --quiet
docker build -f infra/docker/api.Dockerfile -t wpay-api:ci .
helm lint helm/wpay && helm template wpay helm/wpay >/dev/null
kubeconform -strict -summary k8s/*.yaml
```

Base images are pinned by digest in Dockerfiles, compose and CI. The deploy
workflow adds provenance/SBOM attestations and signs images with cosign
keyless OIDC, then verifies signatures before Helm upgrade.

## What is not tested

- Mainnet execution, real funds, or any external audit.
- The real Freighter extension in a browser. The Playwright suite mocks the
  provider; the adapter and signing helpers are unit tested. The Testnet invoice
  run used generated keypairs through the SDK. Real-extension signing is covered
  only by the opt-in `pnpm test:e2e:freighter` Chromium run, not CI.
- Real iOS Safari, Android Chrome or Firefox Android devices. The Playwright
  matrix approximates mobile engines with pinned 360×800 profiles; physical
  devices, native wallet apps, PWA install/offline behavior and pixel snapshots
  are not part of CI.
- Real-wallet Testnet submission from the browser (the API-side Testnet E2E runs
  are recorded in `deployments/testnet-e2e.json` and
  `deployments/testnet-invoice-e2e.json`, but neither loads Freighter).
- The hosted deployment running migration `0008` and the settlement-automation
  routes: `GET /v1/admin/settlements/automation` returned `404` when checked on
  2026-11-22. The automation Testnet run used a local API process.
- A production backup: the local encrypted restore drill passes, but the
  scheduled workflow fails closed for missing production secrets.
- Cluster deployment, live Prometheus scraping/alert delivery, Argo sync, image
  signing and the deploy workflow, which require infrastructure credentials.
- Long-running incident drills and chaos scenarios; backup/restore and encrypted
  backup round-trips are automated, but failover RTO/RPO is not measured.

The latest recorded remote green run is code commit `55bf153` (2026-11-30):
CI run 46420410204 and Security run 46420410164 succeeded, including the Soroban
`clippy -D warnings` gate, 157 Rust tests, both resource benchmarks, the WASM
build, TypeScript workspace, browser wallet flow, indexer/API container builds,
k6 load test, CodeQL, Trivy, Gitleaks and the dependency audit. All push checks
completed and none was skipped. Dependency review is PR-only: the pinned
OSV-Scanner workflow ran on PR
[#6](https://github.com/Win-Pay/W-Pay/pull/6) (run
[46420474061](https://github.com/Win-Pay/W-Pay/actions/runs/46420474061)),
scanning `pnpm-lock.yaml` and `packages/contracts/Cargo.lock` on both revisions
and uploading SARIF; all 15 PR checks passed. Image signing runs in the deploy
workflow and was not executed.

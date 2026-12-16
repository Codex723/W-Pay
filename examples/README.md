# Runnable TypeScript examples

These examples are checked by `pnpm examples:typecheck` and bundled by
`pnpm examples:build` into `dist/examples/*.mjs`. They use only the local
`@wpay/*` packages (via TypeScript path aliases and esbuild aliases), Node
builtins, and public API/contract interfaces. They do not deploy contracts.

## Environment variables

`examples/config.ts` normalises the environment and validates base URLs.
`WPayApi` takes the API **origin** (no `/v1`); raw REST paths are
`${API_PUBLIC_URL}/v1`. `WEB_PUBLIC_URL` is used only to print checkout links.

| Variable | Local | Testnet | Production |
| --- | --- | --- | --- |
| `WPAY_ENV` | `local` | `testnet` | `production` |
| `API_PUBLIC_URL` | default `http://localhost:4000` | required | required, HTTPS only |
| `WEB_PUBLIC_URL` | default `http://localhost:3000` | required | required, HTTPS only |
| `STELLAR_NETWORK` | default `testnet` (set `futurenet` if you deployed there) | must be `testnet` | must be `mainnet` |
| `STELLAR_RPC_URL` | optional override | optional override | optional override |
| `WPAY_ALLOW_MAINNET=1` | refused for mainnet unless set | not needed | required by the examples |

There is no audited mainnet deployment. The examples abort for
`WPAY_ENV=production` or a mainnet `STELLAR_NETWORK` unless
`WPAY_ALLOW_MAINNET=1` is explicitly set. The hosted Testnet API was on an older
build as of 2026-12-04 (missing `/v1/assets` and `/v1/payment-links` and two
migrations); see the [developer portal](../docs/DEVELOPER_PORTAL.md) and root
README for redeploying it. Prefer the local stack or a self-hosted Testnet
deployment with current code and initialised contracts.

Other variables used by individual examples:

| Variable | Used by | Meaning |
| --- | --- | --- |
| `WPAY_MERCHANT_ID` | `quickstart`, `payment-link` | API merchant id printed by `bootstrap-merchant` |
| `WPAY_MERCHANT_SECRET` | all merchant flows | Stellar wallet secret `S...` for the merchant |
| `WPAY_PAYER_SECRET` | `quickstart`, `payment-link` | Stellar wallet secret `S...` for the payer |
| `WPAY_OPERATOR_SECRET` | `bootstrap-merchant` | Stellar wallet secret `S...` holding the contract `Operator` role |
| `WPAY_TOKEN_CODE` | `quickstart`, `payment-link` | Asset code to resolve from `/v1/assets` (default `XLM`) |
| `WPAY_AMOUNT` | `quickstart`, `payment-link` | Positive base-unit amount string (default `10000000`) |
| `WPAY_MERCHANT_SETTLEMENT_ADDRESS` | `bootstrap-merchant` | Settlement `G...` address (defaults to merchant wallet) |
| `WPAY_MERCHANT_NAME` | `bootstrap-merchant` | Merchant name up to 64 chars (default `Sandbox Merchant`) |
| `WPAY_REGISTRY_WAIT_MS` | `bootstrap-merchant` | Indexer projection wait in ms (default `120000`) |
| `CONTRACT_MERCHANT_REGISTRY_ID` | `bootstrap-merchant` | MerchantRegistry contract id (also required by the API) |
| `WPAY_WEBHOOK_SECRET` | `webhook-receiver` | Endpoint secret (`whsec_...`) returned once at creation |
| `PORT` / `WEBHOOK_PATH` | `webhook-receiver` | Listen port (default `4242`) and path (default `/webhooks/wpay`) |

Non-production examples auto-fund missing accounts with Friendbot. On Testnet
you can also fund an account manually with Friendbot. Keys are ordinary
Stellar secret seeds; keep them in environment variables or a secret manager
and never commit them.

## Build and run

```bash
pnpm install
pnpm examples:typecheck
pnpm examples:build
node dist/examples/bootstrap-merchant.mjs
node dist/examples/quickstart.mjs
node dist/examples/payment-link.mjs
node dist/examples/webhook-receiver.mjs
```

### Local stack

Run Postgres, the API, the indexer and contracts from the repository
(see [docs/INSTALL.md](../docs/INSTALL.md) and [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)).
Set `WPAY_ENV=local` (defaults to API `http://localhost:4000`, checkout
`http://localhost:3000`, Stellar `testnet`). The API and your shell must share
the same `CONTRACT_*_ID` values and `STELLAR_NETWORK`. Contracts must be deployed
and initialised.

```bash
export WPAY_ENV=local
export CONTRACT_MERCHANT_REGISTRY_ID=C...
export WPAY_MERCHANT_SECRET=S...
export WPAY_OPERATOR_SECRET=S...
node dist/examples/bootstrap-merchant.mjs
export WPAY_MERCHANT_ID=m_...
export WPAY_PAYER_SECRET=S...
node dist/examples/quickstart.mjs
node dist/examples/payment-link.mjs
```

### Testnet

```bash
export WPAY_ENV=testnet
export API_PUBLIC_URL=https://api.example.testnet
export WEB_PUBLIC_URL=https://checkout.example.testnet
export CONTRACT_MERCHANT_REGISTRY_ID=C...
# same bootstrap -> quickstart -> payment-link sequence
```

`bootstrap-merchant` needs the API and indexer running and reading the same
contracts, plus an operator wallet holding the contract `Operator` role. It
polls `GET /v1/merchants/:id` until `registryId` matches and `status` is
`ACTIVE`; if the indexer is not running it fails with an explanation rather
than faking state.

### Production guard

`WPAY_ENV=production` requires HTTPS `API_PUBLIC_URL` and `WEB_PUBLIC_URL`,
mainnet passphrase and `WPAY_ALLOW_MAINNET=1`. Do not use this with real funds:
there is no audited deployment. The examples exist to demonstrate base-URL and
network configuration, not to encourage mainnet use.

## Webhook receiver

Create an endpoint with `POST /v1/webhooks` (authenticated, merchant-scoped)
and save the `secret` returned once. For a local receiver, start the API with
`WEBHOOK_ALLOW_PRIVATE_TARGETS=1` so loopback/private URLs pass the URL guard;
production requires public HTTPS. Then:

```bash
export WPAY_WEBHOOK_SECRET=whsec_...
node dist/examples/webhook-receiver.mjs
# point the webhook endpoint at a public URL that forwards to
# http://localhost:4242/webhooks/wpay
```

The receiver verifies `x-wpay-signature` over `"<x-wpay-timestamp>.<raw body>"`
with `verifyWebhook` (300 s default tolerance), rejects invalid/stale requests
with `400`, deduplicates delivery ids, and returns `200` quickly. Non-2xx,
timeouts and network failures are retried with exponential backoff and jitter;
see [docs/ERRORS.md](../docs/ERRORS.md) and [docs/QUICKSTART.md](../docs/QUICKSTART.md).

## Files

- `config.ts` — target/network/base-URL parsing and the mainnet execution guard.
- `lib.ts` — wallet login, friendbot funding, verified asset resolution,
  merchant checks, invoice payment (persist hash, submit, confirm without
  re-signing) and contract invocation helpers.
- `quickstart.ts` — first invoice payment from wallet login through confirmation.
- `payment-link.ts` — create, preview, redeem and pay a payment link.
- `bootstrap-merchant.ts` — create/wallet-auth a merchant, register and approve
  it on chain, wait for indexer projection.
- `webhook-receiver.ts` — minimal raw-body signature-verifying webhook receiver.

Related docs: [developer portal](../docs/DEVELOPER_PORTAL.md),
[quickstart](../docs/QUICKSTART.md), [API reference](../docs/API.md) and
[error catalogue](../docs/ERRORS.md).

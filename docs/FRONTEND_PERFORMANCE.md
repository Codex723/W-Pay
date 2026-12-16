# Frontend bundle splitting and budgets

Issue #72 split the customer checkout and the two dashboards into route- and
panel-level chunks and stopped workspace packages from forcing
`@stellar/stellar-sdk` into every first paint.

## Before / after measurements

Production builds (`pnpm build`), route `/`, gzip kB. Before values are the Next
build output on `main`; after values come from
`scripts/check-bundle-budget.mjs` (the script reads the same initial chunks from
`.next/app-build-manifest.json`, so values match the Next output within
rounding).

| App | Route chunk before | Route chunk after | First-load JS before | First-load JS after |
| --- | ---: | ---: | ---: | ---: |
| `@wpay/web` | 267.0 | 8.9 | 373.0 | 115.5 |
| `@wpay/merchant-dashboard` | 265.0 | 8.0 | 368.0 | 111.2 |
| `@wpay/admin-dashboard` | 263.0 | 7.8 | 366.0 | 111.0 |

Largest non-initial (lazy) chunk after the split: 185.7 kB for `@wpay/web`
(`@stellar/stellar-sdk`, requested only when paying), 2.8 kB for each dashboard
(first activated tab panel). Initial checkout chunks no longer contain
`QRCodeSVG`, `@stellar/stellar-sdk` or the Freighter provider. Dashboard chunks
contain neither Stellar nor wallet runtime at all.

## What loads when

- **Workspace packages** (`@wpay/sdk`, `@wpay/hooks`, `@wpay/ui`) now emit both
  CommonJS (`dist/`) and ESM (`dist/esm/`, marked with a nested
  `{"type":"module"}`) and declare `sideEffects: false` plus explicit `exports`
  conditions and subpaths (`@wpay/sdk/api`, `/soroban`, `/wallet`;
  `@wpay/hooks/freighter`, `/session`, `/format`, `/async`, `/tabs`). The CJS
  build is kept for Node consumers such as `@wpay/api`; Next/Webpack consumes
  ESM and tree-shakes the barrel. This was the main fix: the previous CJS barrel
  pulled `@stellar/stellar-sdk` into any import of `WPayApi` or
  `formatAmount`.
- **Merchant and admin dashboards** are shells plus `next/dynamic` feature
  panels (`src/features/*.tsx`) created with `ssr: false`, a per-panel loading
  fallback (`PanelLoading`) and `LazyPanel`'s error boundary. Only the active
  panel is mounted, so inactive tab DOM does not confuse tests or assistive
  technology; drafts, loaded data and errors survive tab switches through the
  `usePanelState` module cache in `@wpay/hooks/tabs`, which is cleared on
  logout. Only APIs for activated panels are called.
- **Checkout** keeps the landing/first paint free of QR and wallet runtime.
  `CheckoutQr` (and `qrcode.react`) loads when an open invoice is displayed,
  wrapped in `QrBoundary` so a failed chunk shows copy instead of breaking
  payment. Freighter helpers load when connecting, and
  `transactionHashFromXdr` loads when paying. The loading fallback and failure
  fallback are both visible in the browser tests.

## Budget enforcement

`scripts/bundle-budget.json` sets gzip budgets for each app:

| App | `firstLoadKb` | `routeChunkKb` |
| --- | ---: | ---: |
| `@wpay/web` | 145 | 25 |
| `@wpay/merchant-dashboard` | 145 | 25 |
| `@wpay/admin-dashboard` | 145 | 25 |

`scripts/check-bundle-budget.mjs` sums gzip bytes for the `/page` entry in
`.next/app-build-manifest.json` (first-load JS), the `app/page-*.js` route chunk,
and reports the largest lazy chunk for visibility. It also checks each app's
`forbiddenInitial` runtime markers (QR description and wallet error text in
`@wpay/web`; wallet error text in both dashboards) to catch lazy code leaking
back into first-load chunks. It exits non-zero when a budget is exceeded, a
forbidden marker appears, and warns above 90% of a budget.

Each app's `build` script runs `next build` followed by
`node ../../scripts/check-bundle-budget.mjs --app <app>`, so `pnpm build` and CI
fail on a significant regression without a separate workflow step. To check
existing production builds (for example after running only a subset of builds):

```bash
pnpm build
pnpm check:bundle                              # all apps
node scripts/check-bundle-budget.mjs --app web # one app
```

To refresh the numbers manually, inspect the build table or run
`pnpm check:bundle`; update this document and the budgets in the same PR when a
deliberate feature increases them.

## Manual sanity check

The Playwright `*-lazy.spec.ts` specs cover lazy activation, loading fallbacks,
chunk-failure boundaries, tab state/error retention and that wallet/QR code
stays out of initial chunks. For a visual check, run a production build (`pnpm build` then
`pnpm --filter @wpay/web start` and the dashboard apps), open DevTools Network
with Slow 4G and 4x CPU throttling, and verify:

1. Checkout `/` does not request the QR or wallet/SDK chunks until an invoice is
   opened or a wallet/payment action is taken; landing copy is interactive
   before those chunks arrive.
2. Dashboard `/` fetches no tab API until that tab is clicked; the first click
   shows the loading card briefly on throttled networks and later visits show
   the retained panel state without refetching.
3. Blocking a feature chunk in the Network request-blocking panel shows
   "Section unavailable" / "Reload page" for dashboards and the QR fallback (with
   checkout still usable) on web.

# W-Pay Mobile

Installable PWA for looking up a W-Pay invoice from a phone.

## Scope

This app is a **read-only invoice lookup**. It displays the merchant profile,
invoice status, due date, memo, amount formatted with the resolved asset's
decimals, asset identity/issuer/network/verification disclosure, and the fee/net
breakdown returned by the public invoice endpoint. Wallet connection and payment
stay in the browser checkout so a payment is never shown as complete without a
network confirmation.

Query parameters:

- `?invoice=INV-YYYYMM-XXXXXX` populates the field and looks the invoice up
  automatically. Malformed codes show an inline validation error instead of
  calling the API.

## Configuration

Both variables are read at build time:

- `VITE_API_URL` — backend origin (validated like `NEXT_PUBLIC_API_URL`).
- `VITE_CHECKOUT_URL` — public checkout origin used when copying payment links.
  Must be an absolute `https://` origin (plain `http://localhost` is allowed for
  local development). There is **no hardcoded production fallback**: a missing
  or invalid value shows a visible configuration error in the UI.

Local development falls back to `http://localhost:4000` (API) and
`http://localhost:3000` (checkout) when the variables are unset.

## Standalone and offline behavior

The web app manifest declares `display: standalone`, `start_url: "/"`,
`scope: "/"` and 192/512/maskable icons so browsers can install it to the home
screen. Deep links and last-known invoice data are not cached: the app does not
register a service worker, so offline use shows the standard browser network
error and every lookup requires a live API response rather than serving stale
payment data.

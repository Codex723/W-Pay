# W-Pay Invoice Helper extension

Browser extension (Manifest V3) for quickly checking a W-Pay invoice and copying
its checkout link. The popup is a read-only lookup companion; payment signing
happens on the W-Pay checkout page opened in a browser tab.

## Build and load locally

```bash
pnpm --filter @wpay/extension build
```

This copies the manifest, popup/options pages, scripts and icons into
`apps/extension/dist` and fails if any asset referenced by `manifest.json` is
missing.

- **Chrome / Edge**: open `chrome://extensions` (or `edge://extensions`), enable
  Developer mode, choose **Load unpacked**, and select `apps/extension/dist`.
- **Firefox**: open `about:debugging#/runtime/this-firefox`, choose **Load
  Temporary Add-on**, and select `apps/extension/dist/manifest.json` (see the
  Firefox packaging note below).

## Configuration

Both origins are configured in the popup settings or the extension options page:

- **API base URL** — backend origin used for
  `GET {origin}/v1/invoices/public/{number}`. Must be an `https://` origin
  (plain `http://localhost` and `http://127.0.0.1` are allowed for development).
- **Checkout origin** — checkout site origin used for copied links
  `{origin}/?invoice={number}`. Same HTTPS requirement.

Values are validated and normalized to their origin (no path, query, fragment
or embedded credentials). There is **no hardcoded production fallback**: until
both origins are configured, lookups and link copying show a clear inline error.
Installations upgraded from 0.1.0 have the old auto-seeded
`https://wpay-web.vercel.app` default cleared during migration; an explicitly
saved custom origin is preserved.

## Permissions justification

| Permission | Why it is needed |
| --- | --- |
| `storage` | Stores the API base URL, checkout origin, settings migration version and the invoice number handed over by the context menu. |
| `activeTab` | Reserved for reading the active tab when the context-menu shortcut runs; no page content is collected. |
| `contextMenus` | Adds the “Look up W-Pay invoice” item when text is selected, which opens the popup with that invoice number. |
| `optional_host_permissions` (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`) | Declared so operators can self-host the API on any HTTPS origin. The extension requests access **only to the exact validated API origin** after an explicit **Look up invoice** click, never to all hosts and never in the background. Checkout link copying does not request host access. |

Permission denial is reported inline with instructions to allow the site in the
extension's Site access settings. There are no content scripts, no analytics and
no remote code.

## Privacy policy draft

> **W-Pay Invoice Helper privacy policy**
>
> The extension processes only the invoice number you type or select, the
> invoice data returned by the W-Pay API origin you configure, and the API and
> checkout origins you configure. Settings and the pending context-menu invoice
> number are stored locally in `chrome.storage.local` on your device. The
> extension sends requests only to the API origin you configure when you ask it
> to look up an invoice, and copies a checkout link to your clipboard only when
> you click “Copy checkout link”. No data is sold, shared with the developer, or
> used for analytics or advertising. Removing the extension clears its local
> storage. For questions or data requests, contact the W-Pay maintainers using
> the support URL in the store listing.

Publish the same text at a public URL and use it as the Chrome Web Store /
Edge Add-ons privacy policy URL.

## Store listing draft

- **Name**: W-Pay Invoice Helper
- **Short description (132 chars max)**: Look up W-Pay invoice status from any tab and copy a checkout link.
- **Category**: Productivity (or Finance if available in the store)
- **Single purpose**: Look up a W-Pay invoice and copy its checkout link.
- **Detailed description**:
  > W-Pay Invoice Helper lets merchants and support teams check an invoice
  > without leaving the tab they are working in. Enter an invoice number or
  > select one in a page and choose “Look up W-Pay invoice” from the context
  > menu. The popup shows the invoice amount and status, and offers a one-click
  > copy of the checkout link for open invoices. Configure your own W-Pay API
  > and checkout origins in the popup or options page; no production origin is
  > hardcoded. The extension never handles private keys or signs payments.
- **Permissions explanation**: paste the table from the Permissions justification
  section.
- **Privacy practices**: not collecting/selling user data beyond the configured
  origin processing described above; disclose clipboard write and local storage.

### Icon and store asset checklist

- [x] Extension icons in `icons/icon-{16,32,48,128}.png` (regenerate with
      `node apps/extension/scripts/generate-icons.mjs`) and action icons in the
      manifest.
- [ ] Store icon 128×128 PNG (reuse `icons/icon-128.png`) and optional 512×512
      promotional icon.
- [ ] At least one screenshot per supported surface: popup with invoice result
      (1280×800 or 640×400), settings/options page, and context-menu entry.
- [ ] Small promo tile 440×280 and large promo tile 920×680 for Chrome Web
      Store; 300×300 logo for Edge Add-ons if requested.
- [ ] Public privacy policy URL and support URL.
- [ ] `docs/EXTENSION.md` (this file) linked from the store listing website.

## Versioning and changelog

`manifest.json` and `package.json` share the same semantic version. Update both
and add an entry to `apps/extension/CHANGELOG.md` for every release, then tag the
commit (`extension-vX.Y.Z`) so store submissions match a repository commit. Bump
the patch for fixes, minor for new popup features/permissions, and major if the
manifest or permission model changes incompatibly.

## Packaging

1. Run `pnpm --filter @wpay/extension build`.
2. Zip the **contents** of `apps/extension/dist` so `manifest.json` sits at the
   archive root (no top-level folder):

```bash
cd apps/extension/dist && zip -r ../wpay-extension-0.2.0.zip .
```

3. Upload the zip to the Chrome Web Store Developer Dashboard or Microsoft
   Partner Center (Edge Add-ons). Store reviews need the permission
   justifications and privacy policy URL above.

**Firefox packaging note**: Firefox does not run `background.service_worker`
with the same manifest shape as Chromium. For an AMO/Firefox build, replace the
`background` block in the copied manifest with an event page:

```json
"background": { "scripts": ["background.js"] }
```

`background.js` is a classic script, so no other change is required; the popup
and options pages load their ES modules normally. Validate with `web-ext lint`
before submitting to addons.mozilla.org.

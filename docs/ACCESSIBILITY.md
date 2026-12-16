# Accessibility

Scope: checkout (`apps/web`), merchant dashboard (`apps/merchant-dashboard`),
admin dashboard (`apps/admin-dashboard`), mobile PWA (`apps/mobile`) and the
extension popup (`apps/extension`). Target is WCAG 2.1 AA-oriented semantics for
the core flows, verified by automated axe checks, keyboard-only Playwright
flows, contrast/touch-target checks and a documented manual smoke checklist.

## Shared primitives (`packages/ui`)

- **`Tabs`** implements the WAI-ARIA tabs pattern: every tab has an `id`,
  `aria-controls` pointing at its panel, `aria-selected`, and roving
  `tabindex` (`0` on the active tab, `-1` elsewhere). Arrow Left/Right (and
  Up/Down) move focus and selection, Home/End jump to the first/last tab, and
  the active panel is a `role="tabpanel"` labelled by its tab's `id`. Enter and
  Space activate a focused tab through the native button.
- **`Field`** generates a control id with `useId`, associates `<label for>` with
  the control, and clones the child input/select/textarea to pass `id`,
  `aria-describedby` and `aria-invalid`. Hint and error text get their own ids
  and are appended to `aria-describedby`; an error renders with `role="alert"`.
- **`Input`, `Select`, `Textarea`** accept `id`, `describedBy`, `invalid` and
  `ariaLabel` and map them to `aria-describedby`, `aria-invalid` and
  `aria-label`.
- **`Button`** sets `aria-busy` while `loading`, disables itself to prevent
  double submission, and keeps its decorative spinner `aria-hidden`.
- **`Spinner`** is a `role="status"` with visually hidden "Loading" text.
- **`Alert`** uses `role="alert"`/`aria-live="assertive"` for errors and
  `role="status"`/`aria-live="polite"` for info/success, so status and error
  announcements are single, consistent live regions.
- **Focus**: `:where(a, button, input, select, textarea, [tabindex]):focus-visible`
  draws a 2px primary outline with 2px offset; dashboard tabs and the extension
  popup have equivalent visible focus styles.
- **Touch targets**: primary buttons, form controls and tabs have a 44px minimum
  height (32px for compact table action buttons, still above the 24px AA
  minimum).

## Application semantics

- **Merchant dashboard**: eight sections switch through the shared `Tabs`
  component (`merchant-sections`). All ten data tables render a visually hidden
  `<caption>`, header cells use `<th scope="col">`, and icon-only action headers
  have a visually hidden "Actions" label. Loading account/analytics states use
  `role="status"` on a single text node (plus `Spinner` where applicable).
- **Admin dashboard**: five sections switch through `Tabs` (`admin-sections`).
  All five tables have captions and `scope="col"` headers. The audit filter and
  settlement-window inputs have explicit accessible names. Login and shell
  pages use `<main>` landmarks and a page heading.
- **Checkout**: the invoice-number field receives its hint through
  `aria-describedby`. Lookup/payment errors stay in one `Alert`, progress text
  uses one `role="status"` region, `Button loading` sets `aria-busy` with a
  hidden spinner, and the QR `QRCodeSVG` has a title. The success receipt
  displays the confirmed hash in one status alert without duplicating the
  progress message.
- **Mobile PWA**: uses the shared `Field`/`Input`/`Button`/`Alert` primitives,
  has a `<main>` landmark and an `h1`, and shows lookup errors in one alert.
- **Extension popup**: wraps content in `<main>`, labels both inputs, exposes
  lookup status through `#result` (`role="status"`, `aria-live="polite"`,
  `aria-atomic="true"`), sets `aria-busy` on the lookup button while working,
  and gives the dynamically created copy button `type="button"`.

## Automated verification

`pnpm test:browser` runs all Playwright projects. The `a11y` project
(`tests/playwright/a11y.spec.ts`) uses `@axe-core/playwright` with tags
`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and fails on any `serious` or
`critical` violation. There is currently **no axe allowlist** and no suppressed
finding.

Axe runs against these states:

| App | States checked |
| --- | --- |
| Checkout | initial lookup, open invoice with QR, keyboard error recovery, connected wallet, confirmed payment |
| Merchant dashboard | signed-out login, rejected sign-in error, Overview, Payments, Invoices, Links, Refunds, Settlements, Subscriptions, Developers |
| Admin dashboard | signed-out login, rejected sign-in error, Merchants, Audit, Indexer, Treasury, Settlements |
| Mobile PWA | initial lookup, error alert, found invoice result |
| Extension popup | initial popup, invoice result with copy button |

Keyboard-only tests use real Chromium key events (`Tab`, `Shift+Tab`,
`Enter`, `ArrowLeft/Right`, `Home`, `End`, typing) and assert focus location,
roving tabindex, `aria-controls`/`tabpanel` linkage, error recovery and focus
retention:

- Checkout: tab to invoice field, submit a bad number, recover by editing and
  resubmitting, open the invoice, connect the mocked Freighter wallet and pay
  with Enter; the confirmed status and `aria-busy` transitions are asserted.
- Merchant and admin: tab through email/password/sign-in, submit wrong
  credentials, confirm `aria-invalid` and accessible description on the
  password field, recover with the correct password, then switch tabs with
  arrows/Home/End and check every panel.
- Mobile: keyboard lookup error then recovery to a found invoice.
- Extension: keyboard entry and Enter activation of the lookup button.

Every state also runs a touch-target check: visible buttons, inputs, selects,
textareas and tabs must be at least 24×24 CSS pixels. Shared primary controls
are 44px tall.

Run locally:

```bash
pnpm exec playwright install --with-deps chromium
pnpm test:browser
```

Measured 2026-12-16 on this checkout: 14 Playwright tests passed across the
`checkout` (5), `merchant` (2), `admin` (2) and `a11y` (5) projects. The
existing checkout/merchant/admin specs are unchanged.

## Color contrast audit

Axe's `color-contrast` rule passed in every state above (this covers all
visible text and controls in those states). Key token ratios computed against
their backgrounds:

| Foreground / background | Ratio | Use | Result |
| --- | --- | --- | --- |
| `#ffffff` on `#3f6fe8` (`--wp-primary-strong`) | 4.52:1 | primary button, landing CTA, popup button | passes AA text and non-text controls |
| `#ffffff` on `#c0394f` danger button | 5.33:1 | danger button | passes AA |
| `#5b8cff` on `#0b1020` | 5.99:1 | links, focus outline, accents | passes AA |
| `#93a0bd` on `#121a2e` (`--wp-muted` on surface) | 6.60:1 | secondary text, table headers | passes AA |
| `#e8ecf7` on `#121a2e` | 14.65:1 | body text | passes AAA |
| `#2fbf83` on `#121a2e` | 7.34:1 | success text | passes AAA |
| `#e0a53a` on `#121a2e` | 7.93:1 | warning text | passes AAA |

The earlier white-on-`#5b8cff` (3.16:1) buttons and white-on-`#e2566a`
(3.64:1) danger buttons were replaced with the stronger tokens above.

## Manual keyboard and screen-reader smoke checklist

Automated keyboard-only Chromium flows passed on 2026-12-16 (evidence above).
A physical screen-reader session (VoiceOver on macOS/iOS or NVDA on Windows)
was **not executed** in the Linux container used for this change; record the
result below before treating a release as screen-reader verified.

| Check | VoiceOver (Safari/macOS or iOS) | NVDA (Firefox/Chrome on Windows) |
| --- | --- | --- |
| Checkout: focus order moves brand → invoice field (hint read) → Find invoice; bad number announces the alert; corrected submit opens invoice details and QR; Pay announces progress once and success once | Not run here | Not run here |
| Checkout: connecting wallet announces the connected wallet and `Pay invoice` state | Not run here | Not run here |
| Merchant sign-in: email/password labels, rejected sign-in announces error and marks password invalid, success lands on "Merchant operations" | Not run here | Not run here |
| Merchant tabs: Tab enters the tablist on the selected tab; arrows/Home/End move and activate; panel is announced with the tab name; tables read caption + column headers | Not run here | Not run here |
| Admin sign-in and all five tabs, including audit filter name and settlement-window link input name | Not run here | Not run here |
| Mobile PWA: lookup error and result are announced; copy link button name is clear | Not run here | Not run here |
| Extension popup: API URL and invoice labels, lookup status announced, copy checkout link button reachable | Not run here | Not run here |
| No repeated announcement when loading finishes (spinner decorative, one status region) | Not run here | Not run here |

Keyboard-only manual sanity (no pointer) follows the same sequence as the
automated tests: Tab through checkout lookup/pay, merchant/admin sign-in error
recovery and tab arrows/Home/End, mobile and extension lookups; focus must stay
visible and return to the active control after errors.

## Known limitations

- Automated axe and Chromium keyboard checks cover the mocked API states in
  `tests/playwright/a11y.spec.ts`, not live Testnet/hosted deployments.
- Browser/OS screen readers differ in announcement timing; the manual matrix
  above must be completed on target assistive technology before release.
- Color contrast is verified for the dark theme currently shipped; a future
  light theme needs the same axe and ratio audit.

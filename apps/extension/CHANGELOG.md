# Changelog

## 0.2.0

- Add 16/32/48/128 PNG extension and action icons plus a reproducible icon generator.
- Add validated popup/options settings for API and checkout origins; reject non-HTTPS, non-origin and malformed values.
- Remove the hardcoded production checkout fallback and migrate/clear the legacy seeded default.
- Request optional host permission only for the exact validated API origin on explicit lookup, with actionable denial messages.
- Validate checkout origin before copying links and report copy success/failure accessibly.
- Add automated tests for URL validation, settings migration/persistence, permission denial and link generation.

## 0.1.0

- Initial popup lookup, context-menu shortcut and checkout link copy.

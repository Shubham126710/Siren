# Security Policy

## Supported Versions

Only the latest alpha release line receives security fixes and updates.

| Version | Supported |
| --- | --- |
| `v0.3.x-alpha` | :white_check_mark: |
| `< v0.3.0-alpha` | :x: |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, submit a private report via GitHub Security Advisories:

- **Report privately:** https://github.com/Shubham126710/Siren/security/advisories/new

Include as much context as helpful (affected version, OS, reproduction steps, and potential impact). You can expect an initial acknowledgment within **7 days** and status updates as the issue is triaged and patched.

## Security & Privacy Scope

- **Local-First Architecture:** Guest mode stores EQ presets, `last_seen` breadcrumbs, colorway preferences, and capped 7-day usage stats locally in `profiles.json` with zero ads or third-party analytics.
- **Secrets Hygiene:** API keys, `.env` files, and signing credentials are never committed to the repository. Release builds inject Firebase configuration strictly via encrypted GitHub Actions secrets.
- **Owner-Only Cloud Rules:** Optional Cloud Firestore preset sync isolates data per authenticated user under `users/{uid}/eq_presets/{presetId}` (`firestore.rules`). Location breadcrumbs and usage stats are never synced to Firestore.
- **Bluetooth Write Guardrails:** Unverified vendor RFCOMM commands (e.g., experimental `OPOv1 ch.6` writes) are disabled by default behind explicit user opt-in (`experimental_writes`) and require live ACK validation before updating UI state.

# QA & security audit — 1.4.0

Scope: static source audit + the automated test suites, run before the
1.4.0 release. This is **not** a device, browser or CI verification:
login flows, the Android widget, desktop installers and auto-launch
still need the real-machine checks in
[RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md). Builds remain **unsigned**
and **Google sign-in may be blocked inside embedded browsers**.

## Checked and holding

- **No account-password fields.** The only masked inputs are the three
  optional app-PIN fields on web (and the numeric PIN field on
  Android). No login form exists on any platform.
- **No hardcoded secrets** in shipped sources (grep scan in
  `tests/security-audit.test.js`); secret-looking strings in tests are
  synthetic fixtures.
- **Official-host allowlists** (desktop + Android, kept in sync by
  test): look-alike hosts, userinfo tricks, embedded credentials,
  non-standard ports, `http:` downgrade and `javascript:`/`data:`/
  `file:` URLs are rejected; redirects are re-checked; other links go
  to the system browser (https only). The shell UI sends a profile id,
  never a URL.
- **Electron hardening:** `contextIsolation`, no Node integration,
  sandbox on, minimal preload, IPC rejects unknown senders, profile
  pages get no preload/Node access, shell navigation is blocked.
- **Android:** `allowBackup=false`, cleartext traffic off, profile
  activities unexported, WebView file/content access off, mixed
  content never allowed, Safe Browsing on, `savePassword=false`,
  SSL errors not bypassed.
- **Web CSP:** `connect-src 'none'`, `object-src 'none'`,
  `base-uri 'none'`, `form-action 'none'`, `no-referrer`; profiles
  open only via the services table with `noopener`.
- **PIN:** salted PBKDF2 (crypto-random salt), constant-time compare
  on Android, wrong-attempt cooldown, PIN/hash never exported.
- **Imports/backups/packs:** allowlist-copied fields, size/count caps,
  prototype-pollution and prototype-key services rejected, secret-
  shaped items dropped from shareable packs, backups carry no
  passwords/cookies/sessions/PIN at any depth.
- **Search/library memory (1.4.0, all platforms):** recent searches
  are remembered only when acted on, capped, and secret-shaped queries
  are refused (and purged on load on desktop); remembered
  `{{variable}}` values drop secret-shaped keys/values; recent
  searches, variable values, checklist progress and sort choices are
  device-local and stripped from desktop backup export/import
  (`tests/electron-wave6.test.js`). Desktop global search runs in the
  main process over local data only; the new IPC channels are
  sender-checked like the rest and accept no URL/password.
- **Vault redaction:** token/secret label family, JWT, PEM blocks,
  Basic auth and URL credentials redacted. It is a safety net for
  obvious shapes, not a guarantee — never paste a password.

## Fixed in 1.4.0

- **Release tag guard:** `.github/workflows/release.yml` now has a
  `verify` job every platform build depends on. It fails the release
  if the tag (or manual `release_tag`) does not equal
  `v<electron/package.json version>`, or if Android `versionName` /
  web `APP_VERSION` drift from it — so a mismatched tag can no longer
  publish mislabelled assets. Pinned by a test in
  `tests/security-audit.test.js`.

## Residual risks (known, not fixed in 1.4.0)

- **Unsigned builds / debug-signed APK** — SmartScreen, Gatekeeper
  and "install unknown apps" warnings are expected.
- **No `electron/package-lock.json`** — CI runs `npm install`, so
  desktop builds are not reproducible and dependency versions can
  drift between runs. Commit a lockfile and switch CI to `npm ci`.
- **Electron 33 / electron-builder 25 and Android targetSdk 34 are
  aging** — plan a dependency/SDK upgrade pass with real-device
  re-testing rather than bumping blind in a release.
- **GitHub Actions are pinned by major tag, not commit SHA** —
  acceptable for this project, SHA pinning is the stricter option.
- **Web CSP allows inline script/style** (`'unsafe-inline'`) because
  the web build is a single self-contained `index.html`; the
  `connect-src 'none'` policy still blocks exfiltration channels.
- **Android widget-config activity is exported** (the launcher must
  launch it); profile activities are not.

## Test evidence for 1.4.0

- `node --test "tests/*.test.js"` — 186 tests, all passing (incl. `tests/electron-wave6.test.js` desktop parity, 2026-12-29).
- `cd electron && npm test` — 26 tests, all passing.
- Tag guard simulated locally: `v1.4.0` accepted, a stale tag
  rejected, artifact-only (no tag) build allowed.

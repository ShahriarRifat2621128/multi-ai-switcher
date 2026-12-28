# Release notes — 1.4.0

> **Unified version 1.4.0 on every platform**: web (`index.html`
> `APP_VERSION`), Android (`versionName` 1.4.0) and desktop
> (`electron/package.json` 1.4.0) all ship from the same `v1.4.0` tag.
> `tests/version-consistency.test.js` fails if any of them drift apart.
>
> Honest status, up front: builds are **unsigned**, **Google sign-in may
> be blocked inside embedded browsers** (Android WebView / Electron),
> and **CI/device verification is pending** — the 1.4.0 features below
> are in code and covered where noted by automated tests, but they have
> not yet been verified in a full CI release build or on physical
> Windows/macOS/Linux/Android devices. Do not copy this into a GitHub
> Release until the "Before publishing" checklist at the bottom is done
> and every status is re-checked against the tagged code.

Status key: **In code** = implemented in the repo, not yet verified on a
device/CI run · **—** = not part of that platform in 1.4.0 (not
"coming soon" unless a later release says so).

## What's new in 1.4.0 — web, Android and desktop

New for 1.4.0 on web (`index.html`), Android and desktop (Electron):
ranked multi-word global search with recent searches
(secret-looking queries never remembered), pinned/sortable/duplicable vault
briefs, prompt favorites + most-copied sorting + remembered variable values
(secret-looking values never stored), stats insights + counts-only CSV, and
a resumable getting-started checklist. Android also gains in-profile file
uploads (system picker, camera capture when the site asks) and
microphone/camera permission handling (official origin + Android runtime
permission only; everything else denied). Recent searches, remembered
variable values and checklist progress are device-local on every
platform and are never included in a backup export. Pure web logic is
covered by `tests/wave3-features.test.js`, Android wiring by
`tests/android-wave4.test.js` and desktop logic/wiring by
`tests/electron-wave6.test.js` (static contracts for the wiring);
rendered/device behaviour still needs a browser, phone and desktop
GUI pass. Security model unchanged:
no account-password fields, no password storage, official login pages only.

## Highlights

Switch between your own Muse, ChatGPT, Claude and Gemini accounts from one
matte-black app — with no account-password fields, no password storage, and login
only ever on the official sites. 1.4.0 adds the search/vault/prompt/stats/checklist upgrades on every platform
below, on top of the switching and context features from the previous
release: favorites, notes, groups
and tags, streaks, vault version history, prompt packs, keyboard macros,
global search, backup export/import, a Bangla UI toggle on desktop and
Android, an Android home-screen widget, and opt-in desktop auto-launch.

## Features in 1.4.0

| Feature | Web | Android | Desktop (Electron) | Status |
| --- | --- | --- | --- | --- |
| Profile notes ("never write a password here"; ≤500 chars web/desktop, ≤1000 Android; included in your own backup exports) | ✓ | ✓ | ✓ | In code, unverified |
| Favorites ★, groups & tags (Favorites filter, favorites-first sort; desktop pin) | ✓ | ✓ | ✓ | In code, unverified |
| Usage streaks & stats (opens per day, day streak 🔥, local counts only, pruned after 366 days) | ✓ | ✓ | ✓ | In code, unverified |
| Context Vault version history (editing a saved brief adds a version, last 20 kept, restore; line diff on web/desktop) | ✓ | ✓ | ✓ | In code, unverified; diff logic covered by `tests/vault-version-diff.test.js` |
| Prompt & snippet library (local CRUD/search/copy, tags) | ✓ | ✓ | ✓ | In code, unverified |
| Prompt packs (export/import the library as validated JSON; merge-import, duplicates skipped) | ✓ | — | ✓ | In code, unverified; schema covered by `tests/prompt-pack-schema.test.js` |
| Keyboard macros (custom shortcuts; built-in/browser-critical/duplicate keys rejected; paused while typing) | ✓ | — | ✓ | In code, unverified |
| Global search (profiles, vault briefs, prompts, snippets) | ✓ | ✓ | ✓ | In code, unverified |
| Ranked multi-word global search (every word must match; title > tags > body; accent-insensitive, Bangla-safe; ↑/↓ + Enter; recent searches local only, secret-looking queries never remembered) | ✓ | ✓ | ✓ | New in 1.4.0, in code, unverified; logic covered by `tests/wave3-features.test.js`, Android wiring by `tests/android-wave4.test.js`, desktop by `tests/electron-wave6.test.js` |
| Pinned/sortable/duplicable vault briefs + word count | ✓ | ✓ | ✓ | New in 1.4.0, in code, unverified (Android: titled saved briefs beside the working vault) |
| Prompt favorites, most-copied/recently-used sorting, remembered `{{variable}}` values (secret-looking values never stored) | ✓ | ✓ | ✓ | New in 1.4.0, in code, unverified |
| Stats insights (last 7 days vs previous 7, best day, average per active day, switch rate) + counts-only CSV export | ✓ | ✓ | ✓ | New in 1.4.0, in code, unverified (Android daily counts and desktop daily switch counts start with this version) |
| Resumable getting-started checklist (auto-detects progress; hide/reshow — Settings on web/Android, welcome-tour replay on desktop) | ✓ | ✓ | ✓ | New in 1.4.0, in code, unverified |
| In-profile file upload (system picker; camera capture when the site asks; only the picked file is handed over) + mic/camera permission (official origin + runtime permission only, rest denied) | — | ✓ | ✓ | In code, unverified on device; Android wiring covered by `tests/android-wave4.test.js` |
| Backup export/import (profile metadata + vault + library/settings; never passwords, cookies, sessions or PIN; per-platform format — import on the same platform) | ✓ | ✓ | ✓ | In code, unverified; validation covered by `tests/backup-validation.test.js` |
| Chat-export import into the vault (.txt/.md/.json, size-capped, secrets redacted) | ✓ | — | — | In code, unverified |
| Bangla UI toggle (বাংলা; main interface labels only — your profile names, notes, briefs and prompts stay exactly as written; English is the default; web UI is English-only in 1.4.0) | — | ✓ | ✓ | In code, unverified |
| Optional app PIN lock (only a SHA-256 hash stored, salted on web; never exported) | ✓ | ✓ | — | In code, unverified |
| Home-screen widget + app shortcuts (tap a profile on the widget/shortcut, PIN still checked first) | — | ✓ | — | In code, unverified on device |
| Auto-launch at login (**off by default**, explicit opt-in; Windows/macOS packaged builds — Linux has no login-item setting the app can use) | — | — | ✓ | In code, unverified |
| System tray + app menu, minimize-to-tray option | — | — | ✓ | In code, unverified |
| Update check (read-only GitHub Releases check; nothing downloaded or installed silently) | — | — | ✓ | In code, unverified |

## Context Vault

- Smarter local brief builder: goal, key decisions, files, links, next
  steps, blockers, open questions — deduped, length-capped, with obvious
  passwords/API keys in your paste redacted automatically. Still: never
  paste a password.
- Four starter templates on web (bug fix, continue coding, study, writing);
  more copy-paste templates in [docs/VAULT_TEMPLATES.md](docs/VAULT_TEMPLATES.md).
- Saved briefs with version history (above; line diff on web/desktop);
  JSON and Markdown export/import. Everything stays on your device; the
  app never scrapes chats, cookies or sessions. Redaction is a safety
  net for obvious secret shapes, not a guarantee — read the brief before
  pasting it into another account, and never paste a password.

## Security model (unchanged, restated because it is the point)

- **No account-password fields anywhere, on any platform.** No login form exists in
  this app.
- **No password/token storage.** Only profile names you choose, which
  service each opens, and local extras you create yourself (notes,
  favorites, briefs, prompts, macros, usage counts) — all on your device.
- **Official login pages only.** Opening a profile loads the real website
  and you log in there; the app never sees what you type.
- **Isolated profiles.** Desktop: a separate `persist:profile-<id>` session
  partition per profile. Android: its own process + WebView data directory.
  Web: cannot isolate (browsers don't allow it) — profiles open the
  official site in a new tab and share your browser's login.
- **Official-host allowlist (desktop).** A profile page can only navigate
  to that service's official hosts (plus its login identity-provider hosts,
  e.g. `accounts.google.com`); other links open in your system browser. The
  shell UI sends a profile id, never a URL.
- **Hardened desktop shell**: `contextIsolation`, no Node integration,
  sandboxing, minimal preload bridge; profile pages get no preload and no
  Node access.
- **Android**: `allowBackup=false`, HTTPS only, optional app PIN lock (only
  a SHA-256 hash of the PIN is stored; web PIN hash is salted).
  Widget/shortcut launches still go through the PIN check.
- **Deleting a profile wipes its session**; changing a profile's service on
  desktop clears its saved login first.
- **Auto-launch is opt-in and off by default.** Prompt-pack and backup
  import validate the file (shape, sizes, caps, duplicate ids) and drop
  unknown/secret-shaped fields — but an imported pack or backup is still
  user-supplied text: read prompts before sending them anywhere, and keep
  backup files private (they contain your notes and briefs). Backup
  formats differ per platform and are not a cross-platform interchange
  format; import a backup on the same platform that exported it.

## Honest limits

- **Unsigned builds.** No paid developer certificates: Windows SmartScreen
  and macOS Gatekeeper will warn on first launch (Windows: *More info → Run
  anyway*; macOS: right-click → *Open*). The Android APK is debug-signed —
  allow "install unknown apps" for your browser/file manager. Build from
  source if you prefer.
- **Google sign-in may be blocked inside embedded browsers** (Android
  WebView / Electron). Some official sites limit sign-in there; if a login
  fails in the app, that profile needs your regular browser instead. No app
  can honestly promise every embedded login will work.
- **Own accounts only.** This does not create fake accounts, multiply free
  quota, or bypass any service's limits. Each service's terms still apply;
  breaking them can get accounts banned.
- **Android supports a maximum of 8 profiles** (8 process slots).
- **CI/device verification pending.** The 1.4.0 features have not yet
  been verified in a full CI release build or on physical
  Windows/macOS/Linux/Android devices. Automated tests
  (`node --test "tests/*.test.js"` — 186 tests, plus the desktop helper
  suite in `electron/test/`) cover the vault brief builder and its
  shipped web/Electron copies, secret redaction, vault version diff,
  prompt-pack schema, backup validation, the unified 1.4.0 version
  check and the desktop search/vault/library/stats/checklist parity
  helpers; they do not prove login flows, widget behaviour, auto-launch
  or installer behaviour on real machines. Android brief/backup checks
  and desktop renderer-wiring checks in that suite are static
  source-contract checks, not on-device/GUI runs.
- Performance and accessibility numbers are **Data unavailable** until
  measured — see [docs/PERFORMANCE.md](docs/PERFORMANCE.md) and
  [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md). Screenshots are not yet
  taken ([docs/screenshots/README.md](docs/screenshots/README.md)).

## Downloads (1.4.0, once the release is published)

From the Releases page — no login needed to download. Web runs from
`MultiAISwitcher-web.zip`, and from GitHub Pages once Pages is enabled
and deployed (Pages follows `main`, not the tag — see
[docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) §5); Android
`MultiAISwitcher-android.apk`; Windows NSIS installer + portable zip;
macOS dmg/zip for Apple Silicon and Intel; Linux AppImage + tar.gz.
Desktop file names carry the version, e.g.
`MultiAISwitcher-1.4.0-win-x64.exe`; the Android APK and web zip keep
their fixed names (`MultiAISwitcher-android.apk`,
`MultiAISwitcher-web.zip`) and are 1.4.0 by the release tag they are
attached to.

## Before publishing (maintainer checklist)

The full gate is [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md)
(CI dry-run, tag `v1.4.0`, exact 10-asset verification, GitHub Pages,
phone/desktop smoke tests, unsigned-build warnings, Google WebView
login limit, sign-off record). Summary:

- [x] Unify the version number at 1.4.0 (web/Android/desktop; pinned by
      `tests/version-consistency.test.js`). Tagging `v1.4.0` is still to do.
- [ ] CI release workflow green for every platform; artifacts downloaded
      and smoke-tested (install + first launch + add profile + switch).
- [ ] Real-device checks: Android widget + PIN + WebView login attempt;
      desktop auto-launch on Windows and macOS; tray behaviour.
- [ ] Google-sign-in behaviour re-checked and the FAQ updated with what
      actually happened.
- [ ] Every feature row above re-checked against the tagged code on each
      platform (especially web English-only UI vs desktop/Android Bangla).
- [ ] Screenshots taken per docs/screenshots/README.md (demo data only).
- [ ] `node --test "tests/*.test.js"` and `cd electron && npm test` green
      on the tagged commit.

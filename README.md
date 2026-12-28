<p align="center">
  <img src="assets/icons/icon-256.png" width="128" height="128" alt="Multi AI Switcher logo">
</p>

<h1 align="center">Multi AI Switcher</h1>

<p align="center">
  Switch between your own <b>Muse</b>, <b>ChatGPT</b>, <b>Claude</b> and <b>Gemini</b> accounts<br>
  from one app — <b>without ever typing a password into the app</b>.
</p>

<p align="center">
  No account-password fields &nbsp;·&nbsp; No password storage &nbsp;·&nbsp; Official login pages only &nbsp;·&nbsp; Isolated profile sessions
</p>

<p align="center"><b>Current version: 1.4.0</b> — web, Android and desktop
(Windows/macOS/Linux) all ship as 1.4.0 from the same release tag
(<code>v1.4.0</code>). Builds are <b>unsigned</b>, Google sign-in may be
blocked inside embedded browsers, and CI/device verification of the
1.4.0 features is still pending — see
<a href="RELEASE_NOTES.md">RELEASE_NOTES.md</a> and
<a href="#honest-limits">Honest limits</a> before downloading.</p>

---

## Downloads

Get everything from the [Releases page](../../releases) — no login needed to download.
The web version is the same tagged 1.4.0 `index.html`, not a separate
version: open it in any browser, or use GitHub Pages once Pages is
enabled for the repo and deployed (see
[docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) §5 — Pages
follows the `main` branch, not the release tag).

| Platform | File | Notes |
| --- | --- | --- |
| 🌐 Web | GitHub Pages / `MultiAISwitcher-web.zip` | Runs in your browser; opening a profile opens the official site in a new tab |
| 🤖 Android | `MultiAISwitcher-android.apk` | Debug-signed APK; allow "install unknown apps" for your browser/file manager |
| 🪟 Windows | `MultiAISwitcher-1.4.0-win-x64.exe` | Installer (NSIS); SmartScreen may warn because the build is unsigned — *More info → Run anyway* |
| 🪟 Windows (portable) | `MultiAISwitcher-1.4.0-win-x64.zip` | Unzip and run, no install |
| 🍎 macOS (Apple Silicon) | `MultiAISwitcher-1.4.0-mac-arm64.dmg` / `.zip` | Unsigned: first launch via right-click → *Open* |
| 🍎 macOS (Intel) | `MultiAISwitcher-1.4.0-mac-x64.dmg` / `.zip` | Unsigned: first launch via right-click → *Open* |
| 🐧 Linux | `MultiAISwitcher-1.4.0-linux-x64.AppImage` | `chmod +x` then run |
| 🐧 Linux | `MultiAISwitcher-1.4.0-linux-x64.tar.gz` | Unpack and run |

## Features

- **Left ☰ hamburger switcher** everywhere: tap/click ☰, pick a profile, you're switched. The active profile is marked ●.
- **Four services**: Muse (muse.ai), ChatGPT (chatgpt.com), Claude (claude.ai), Gemini (gemini.google.com) — as many profiles per service as you want on desktop/web (Android: up to 8 process slots).
- **Add / edit / delete / search profiles** (desktop: `Ctrl+K` search, `Ctrl+1`–`Ctrl+9` switch, `Ctrl+B` menu; `Cmd` on macOS).
- **Context Vault**: turn a pasted conversation into a clean transfer brief (goal, decisions, files, links, next steps, blockers, open questions) and carry it into another account. Four starter templates on the web version (bug fix, continue coding, study, writing); the brief builder on every platform is local and rule-based — it dedupes repeated lines, caps the brief length, and redacts obvious passwords/API keys from your paste. Saved briefs, JSON export/import — all local. See [docs/VAULT_TEMPLATES.md](docs/VAULT_TEMPLATES.md) for the brief spec plus copy-paste templates (coding bug, study, writing, research, business, exam revision, project handoff).
- **Clear data** per profile wipes that profile's cookies/session completely.
- **Optional app PIN lock** on Android and web (only a salted PBKDF2 hash
  of the PIN is stored, with a wrong-attempt cooldown; the PIN itself is
  never stored or exported).
- **Matte black UI** on every platform: flat `#0B0B0B`, charcoal cards, white text, soft-green accent.
- **Profile notes, favorites ★, groups & tags** — a private note per profile
  (this device and your own backup exports only; never write a password
  there), star favorites with a Favorites filter and favorites-first sort.
- **Usage streaks & stats** — local open counts and a day streak; counts
  only, nothing uploaded, history pruned after 366 days.
- **Vault version history** — editing a saved brief keeps the last 20
  versions with restore (web and desktop also show a line diff).
- **Prompt & snippet library + prompt packs** — reusable prompts/snippets
  locally, exportable/importable as validated JSON packs (schema in
  `tests/prompt-pack-schema.test.js`; never put a password or API key in a pack).
- **Keyboard macros** (web and desktop) — custom shortcuts; built-in,
  browser-critical and duplicate keys are rejected, and macros pause while
  you type.
- **New in 1.4.0 (web, Android and desktop)** — ranked multi-word global
  search (every word must match; title > tags > body; accent-insensitive,
  Bangla-safe; ↑/↓ + Enter; recent searches kept locally, secret-looking
  queries never remembered), pinned + sortable vault briefs (pin, duplicate,
  word count), prompt favorites with most-copied/recently-used sorting and
  remembered `{{variable}}` values (secret-looking values never stored),
  stats insights (last 7 days vs the 7 before, best day, average per active
  day, switch rate) with a counts-only CSV export, and a resumable
  getting-started checklist that auto-detects progress and can be hidden /
  brought back (Settings on web/Android; replaying the welcome tour on
  desktop). Recent searches, remembered variable values and checklist
  progress stay on the device and are never included in a backup export.
  Covered by `tests/wave3-features.test.js` (web logic),
  `tests/android-wave4.test.js` (Android wiring, static) and
  `tests/electron-wave6.test.js` (desktop logic + wiring, static);
  not yet browser/device/desktop-GUI-verified.
- **Android file upload + voice/camera** — inside a profile, site upload
  buttons open the system file picker (camera capture when the site asks
  for it) and only the file you pick is handed to the page; microphone/
  camera are granted only to the profile's official site after the
  Android permission prompt, and denied for everything else.
- **Global search** across profiles, vault briefs and the prompt library,
  plus backup export/import of profile metadata + vault + library/settings
  (never passwords, cookies, sessions or the PIN; backup files are
  per-platform — import a backup on the same platform that made it).
- **Bangla UI toggle** (desktop and Android) — বাংলা translates the main
  interface labels only; your profile names, notes, briefs and prompts stay
  as you wrote them. English is the default, and the web UI is English-only
  in 1.4.0 (your own Bangla text still works everywhere, including vault
  briefs).
- **Android home-screen widget + app shortcuts** — tap a profile from the
  home screen; the PIN lock is still checked first.
- **Desktop auto-launch + tray/menu + update check** — start at login is
  **off by default** and opt-in only (Windows/macOS packaged builds; Linux
  has no login-item setting the app can use), plus system tray / app menu
  and a read-only check for a newer GitHub release (nothing is downloaded
  or installed silently).

All of the above is **in code for 1.4.0 but not yet verified** in a CI
release build or on physical devices — see
[RELEASE_NOTES.md](RELEASE_NOTES.md) for the per-platform status of each
item. Automated tests cover the vault brief/redaction, version diff,
prompt-pack schema, backup validation and version consistency; they do
not prove login flows, the widget, auto-launch or installers on real
machines.

## Security model — why this is safer than "multi account" apps from reels

Those apps ask you to log in inside *their* app, so your password/session passes
through code you cannot see. This app is built the opposite way:

- **No account-password fields anywhere.** There is no login form in this app, on any platform (the optional app PIN uses masked digit inputs; it is not an account password).
- **No password/token storage.** The app stores only the profile names you choose
  (e.g. "Muse — Personal"), which service each profile opens, and Context Vault
  briefs you paste yourself — all locally on your device.
- **Official login pages only.** Opening a profile loads the real website and you
  log in there, exactly like in Chrome. The app never sees what you type.
- **Isolated profiles.** Each profile gets its own session storage, so cookies and
  logins never mix:
  - Desktop (Electron): a separate `persist:profile-<id>` session partition per profile.
  - Android: its own process + WebView data directory (`WebView.setDataDirectorySuffix`).
- **Official-host allowlist (desktop + Android).** A profile page can only navigate to that
  service's official hosts (plus the identity-provider hosts its official login
  page redirects to, e.g. `accounts.google.com`). Other links open in your system
  browser instead. The shell UI can never supply a URL — it sends a profile id and
  the app derives the official address itself.
- **Hardened desktop shell.** The local UI runs with `contextIsolation`, no Node
  integration, sandboxing, and a minimal preload bridge. Profile web pages get
  **no preload and no Node access at all**.
- **Android:** `allowBackup=false` (sessions can't be exported via backup), HTTPS only.
- **Deleting a profile wipes its session.** Changing a profile's service on desktop
  clears its saved login first, so one service's session can never carry into another.

## How switching works

1. Add a profile: pick a service and a name (no password asked).
2. Open it → the official site loads in that profile's isolated session → log in there once.
3. Switch anytime from the top-left ☰ drawer (or `Ctrl+1`–`Ctrl+9` on desktop).
   Each profile stays logged in separately; the active one is marked ●.
4. "Clear data" logs a profile out completely; deleting it removes its session too.

## How Context Vault works

Switching accounts normally loses the conversation. Context Vault fixes that
without touching anyone's session:

1. In the old profile, copy the important conversation text (or a summary).
2. Paste it into Context Vault and tap **Make transfer brief**. The app builds a
   clean brief locally: goal/topic, key decisions, files and links found in the
   text, next steps, blockers, open questions, plus the full context. Repeated
   lines are deduped, the brief is length-capped, and obvious passwords/API
   keys in your paste are redacted automatically — still, never paste a
   password. You can edit the brief before copying.
3. Tap **Copy brief**, open the other profile (another Muse account, ChatGPT,
   Claude…), and paste it as the first message.
4. Briefs can be saved in the vault and exported/imported as JSON.

Vault safety rules: **local-only storage**, **user-initiated only** (you paste your
own context; the app never scrapes chats, passwords, cookies or sessions), and you
can delete a brief anytime. An exported JSON is your own backup file — keep it safe,
because it contains whatever context you pasted.

## Documentation

- **[User guide](docs/USER_GUIDE.md)** — switching step by step, Context
  Vault transfer walkthrough, security model, honest limits.
- **[Vault templates](docs/VAULT_TEMPLATES.md)** — brief format/extraction
  spec and a copy-paste template library: coding bug, study, writing,
  research, business, exam revision, project handoff.
- **[Prompt library](docs/PROMPT_LIBRARY.md)** — original starter prompts
  for transfer, coding, study, writing, research, business, exam revision
  and project handoff, for use in any profile.
- **[FAQ & troubleshooting](docs/FAQ.md)** — Google sign-in blocked in
  embedded browsers, expired sessions, unsigned-build warnings
  (SmartScreen / Gatekeeper / Android), vault quirks.
- **[Release notes — 1.4.0](RELEASE_NOTES.md)** — current version's features
  with per-platform status, security model and honest limits.
- **[Release checklist — v1.4.0](docs/RELEASE_CHECKLIST.md)** — maintainer
  gate for tagging/publishing: CI builds for APK/Windows/macOS/Linux/web,
  GitHub Pages, the exact 10 release assets, phone/desktop smoke tests,
  unsigned-build warnings and the Google WebView login limit.
- **[QA & security audit — 1.4.0](docs/QA_SECURITY_AUDIT.md)** — what was
  checked, the release tag guard added in 1.4.0, and residual risks
  (unsigned builds, no lockfile yet, aging Electron/Android SDK).
- **[Accessibility checklist](docs/ACCESSIBILITY.md)** — WCAG 2.2 AA audit
  checklist (not yet audited) and how to run it.
- **[Performance budgets](docs/PERFORMANCE.md)** — web/desktop/Android
  budgets and how to measure them; runtime numbers are Data unavailable
  until profiled on real hardware.
- **[Screenshots needed](docs/screenshots/README.md)** — the shot list and
  demo-data rules; no screenshots taken yet, none faked.

## Honest limits

- **Some official sites may block or limit sign-in inside an embedded browser**
  (Android WebView / Electron). Google sign-in is the most common case. If a login
  fails in the app, that profile needs your regular browser instead — no app can
  honestly promise every login will work embedded.
- **Own accounts only.** This does not create fake accounts, multiply free quota,
  or bypass any service's limits. Doing that can get accounts banned; each
  service's terms still apply to your accounts.
- Desktop and Android builds in Releases are **unsigned** (no paid developer
  certificates), so Windows SmartScreen / macOS Gatekeeper will warn on first
  launch. The Android APK is debug-signed. Build from source if you prefer.
- Android supports a maximum of **8 profiles** in this version (8 process slots).
- The web version cannot isolate sessions (browsers don't allow it) — profiles
  there open the official site in a new tab and share your browser's login.
- The 1.4.0 features are **in code but not yet verified** in a CI release
  build or on physical devices (CI/device verification is pending);
  automated tests cover the vault brief/redaction, version diff,
  prompt-pack schema, backup validation and version consistency only.
  Performance/accessibility numbers are Data unavailable until measured
  (see docs above), and no screenshots have been taken yet.

## Build from source

### Web
Open `index.html` in any browser. That's it — no build step.

### Desktop (Electron — Windows / macOS / Linux)
```bash
cd electron
npm install
npm start            # run in development
npm run dist:win     # Windows NSIS installer + zip  (run on Windows)
npm run dist:mac     # macOS dmg + zip, x64 + arm64  (run on macOS)
npm run dist:linux   # Linux AppImage + tar.gz       (run on Linux)
```
Installers land in `electron/dist/`.

### Android
```bash
cd android
gradle wrapper --gradle-version 8.7   # no wrapper is committed
./gradlew assembleDebug
```
APK lands in `android/app/build/outputs/apk/debug/`. Needs JDK 17.

### Releases (GitHub Actions)
Pushing a tag like `v1.4.0` runs `.github/workflows/release.yml`: it builds the
Android APK, Windows, macOS (x64 + arm64), Linux and web zip in parallel and
publishes them all to one GitHub Release. The web version deploys to GitHub
Pages via `.github/workflows/pages.yml` (one-time repo setup: *Settings → Pages →
Source: GitHub Actions*). Before tagging or publishing, work through
[docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) — including the
artifacts-only CI dry-run (manual workflow run with `release_tag` left
empty) and verification of all 10 release assets.

## Project layout

```
index.html                  Web version (single file, matte black, drawer + vault)
electron/
  main.js                   Desktop main process: per-profile session partitions,
                            official-host allowlist, shortcuts, local state
  preload.js                Minimal contextBridge for the shell UI only
  renderer/                 Drawer UI: profile list/add/edit/delete/search, vault
  package.json              electron-builder config (win/mac/linux targets)
  build/icon.png            App icon (512×512)
android/                    Kotlin app: isolated WebView per profile, PIN lock
docs/USER_GUIDE.md          Switching, vault transfer, security, limits
docs/VAULT_TEMPLATES.md     Context Vault templates & smarter brief spec
docs/PROMPT_LIBRARY.md      Original starter prompts for every profile
docs/FAQ.md                 Troubleshooting: Google block, sessions, unsigned builds
docs/ACCESSIBILITY.md       WCAG 2.2 AA audit checklist (not yet audited)
docs/PERFORMANCE.md         Performance budgets + how to measure (unmeasured)
docs/RELEASE_CHECKLIST.md   v1.4.0 tag/CI/Pages/asset + smoke-test gate
docs/screenshots/README.md  Screenshot shot list + demo-data rules
RELEASE_NOTES.md            1.4.0 release notes + status per feature
tests/vault-brief.test.js   Brief-extraction reference implementation + tests
tests/vault-brief-parity.test.js  Shipped web/Electron brief copies = reference
tests/redaction.test.js     Secret-redaction coverage on the shipped web copy
tests/vault-version-diff.test.js  Brief version-history diff reference + tests
tests/prompt-pack-schema.test.js  Prompt-pack schema validation reference + tests
tests/backup-validation.test.js   Backup export/import validation (all platforms)
tests/wave3-features.test.js   Web search/vault/library/stats/checklist logic
tests/android-wave4.test.js    Android parity + file/mic wiring (static)
tests/electron-wave6.test.js   Desktop parity logic + wiring (static)
tests/version-consistency.test.js Unified 1.4.0 check (web/Android/desktop/docs)
                            Run all: node --test "tests/*.test.js" (186 tests)
                            Desktop helpers: cd electron && npm test
assets/icons/               Logo PNGs (16–1024) generated from the source artwork
.github/workflows/
  release.yml               Tag v* → build all platforms → GitHub Release
  pages.yml                 Deploy web version to GitHub Pages
  build-apk.yml             Manual APK-only build
```

## License

[MIT](LICENSE)

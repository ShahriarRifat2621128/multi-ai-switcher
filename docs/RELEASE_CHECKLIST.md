# Release checklist — v1.4.0

Maintainer checklist for publishing Multi AI Switcher **1.4.0** (web,
Android, Windows, macOS and Linux from the same `v1.4.0` tag). Work top
to bottom and tick items only when they actually happened — record the
date, tester and device/OS next to anything device-specific.

> **Status: not tagged, not published.** Nothing in this file is done
> until it is ticked with evidence. Builds are **unsigned**, **Google
> sign-in may be blocked inside embedded browsers** (Android WebView /
> Electron), and CI/device verification is pending until the runs and
> smoke tests below pass. Do not upload, tag or publish on the strength
> of this checklist alone — that step needs the maintainer's explicit
> go-ahead.
>
> Companion docs: [RELEASE_NOTES.md](../RELEASE_NOTES.md) (what ships,
> per-platform status), [FAQ.md](FAQ.md) (unsigned-build warnings,
> Google sign-in limit), [ACCESSIBILITY.md](ACCESSIBILITY.md) and
> [PERFORMANCE.md](PERFORMANCE.md) (a release smoke test is **not** an
> accessibility audit or a performance measurement).

## 0. Version freeze — 1.4.0 everywhere

- [x] Every version source says **1.4.0** (verified 2026-12-29, wave7 final QA):
  - Web: `index.html` — `APP_VERSION`, `<meta name="app-version">`,
    title, version badges and footer.
  - Android: `android/app/build.gradle` — `versionName '1.4.0'`,
    `versionCode 6` (versionCode must rise again next release).
  - Desktop: `electron/package.json` — `"version": "1.4.0"`
    (electron-builder stamps this into installer file names and the
    app's installed-version line).
  - Docs: `README.md`, `RELEASE_NOTES.md`, `docs/USER_GUIDE.md`,
    `docs/FAQ.md`, `docs/ACCESSIBILITY.md`, `docs/PERFORMANCE.md` and
    this checklist all name 1.4.0 as the current version.
- [x] `node --test "tests/*.test.js"` green on the exact commit to be
      tagged (includes `tests/version-consistency.test.js`, which fails
      if web/Android/desktop/README/RELEASE_NOTES drift apart).
      Record the test count and date: 186/186, 2026-12-29
- [x] `cd electron && npm test` green on the same commit.
      Record the test count and date: 26/26, 2026-12-29
- [ ] `RELEASE_NOTES.md` feature table re-checked row by row against
      the tagged code (especially: web UI English-only vs Bangla toggle
      on desktop/Android; prompt packs web/desktop only; PIN lock
      web/Android only; widget Android only; auto-launch desktop only,
      off by default; ranked search/recent searches, pinned briefs,
      prompt favorites/variable memory, stats insights/CSV and the
      getting-started checklist on web, Android AND desktop).
- [ ] No secrets, real account names, real chats or personal data in
      the repo, docs or screenshots — demo data only
      (see [screenshots/README.md](screenshots/README.md)). Screenshots
      either taken from the real 1.4.0 app or still honestly listed as
      not taken.
- [ ] Honest limits still stated next to the version in README and
      RELEASE_NOTES: unsigned builds, Google sign-in may be blocked in
      embedded browsers, CI/device verification status. Update that
      status only for platforms that actually pass below — never
      blanket-upgrade "unverified" to "verified".

## 1. Dry-run CI (builds only, publishes nothing)

Do this before tagging so a broken workflow is found without a tag.

- [ ] GitHub → Actions → **Release** → *Run workflow* with
      `release_tag` left **empty**. This runs every platform job in
      `.github/workflows/release.yml` and uploads workflow artifacts,
      but the publish job is skipped, so no GitHub Release is created.
- [ ] All five build jobs green:
  - **Android APK** (`ubuntu-latest`, JDK 17, Gradle 8.7):
    `./gradlew assembleDebug`, renamed to
    `MultiAISwitcher-android.apk`. This is a **debug-signed** APK.
  - **Windows (Electron)** (`windows-latest`, Node 20):
    `electron-builder --win` → NSIS installer + portable zip.
  - **macOS (Electron)** (`macos-latest`, Node 20,
    `CSC_IDENTITY_AUTO_DISCOVERY=false` — unsigned):
    `electron-builder --mac` → dmg + zip for **x64 and arm64**.
  - **Linux (Electron)** (`ubuntu-latest`, Node 20):
    `electron-builder --linux` → AppImage + tar.gz (x64).
  - **Web zip** (`ubuntu-latest`): `MultiAISwitcher-web.zip`
    containing `index.html`, `README.md`, `LICENSE`, `assets/icons`.
- [ ] (Optional, APK only) Actions → **Build APK** →
      *Run workflow* (`.github/workflows/build-apk.yml`) also green.
      It never runs on tags and never publishes a release.
- [ ] Fix and re-run until green. A red job means stop — do not tag
      and hope.

## 2. Tag v1.4.0 (only on explicit maintainer go-ahead)

- [ ] The commit to tag is the same commit that passed §0–§1, and it
      is pushed to `main` first (GitHub Pages deploys from `main`, not
      from the tag — see §5, so `main` and the tag must carry the same
      `index.html`/`assets`).
- [ ] Create and push the tag exactly once:

  ```bash
  git tag v1.4.0
  git push origin v1.4.0
  ```

  Pushing a `v*` tag runs `.github/workflows/release.yml` again, and
  this time the **Publish GitHub Release** job runs: it downloads all
  five jobs' artifacts and publishes them to one release named
  `Multi AI Switcher v1.4.0` via `softprops/action-gh-release`.
- [ ] Do **not** also run the workflow manually with
      `release_tag: v1.4.0` for the same release — pick one route.
      (Manual dispatch with a `release_tag` filled in publishes under
      that tag; empty means artifacts only.)
- [ ] If the tag was pushed on the wrong commit: stop, say so plainly,
      and decide before anyone downloads — never silently move a
      published tag or swap release assets under the same version. A
      fix after downloads means a new patch version (e.g. 1.4.1).

## 3. Release asset verification (exactly 10 files)

Download the assets **from the published GitHub Release page** (not
just from workflow artifacts — verify what users actually get), with
no login, e.g. in a private/incognito window.

- [ ] Exactly these 10 assets, no missing and no extras:

  | # | Asset | From job |
  | --- | --- | --- |
  | 1 | `MultiAISwitcher-android.apk` | Android APK |
  | 2 | `MultiAISwitcher-1.4.0-win-x64.exe` | Windows |
  | 3 | `MultiAISwitcher-1.4.0-win-x64.zip` | Windows |
  | 4 | `MultiAISwitcher-1.4.0-mac-arm64.dmg` | macOS |
  | 5 | `MultiAISwitcher-1.4.0-mac-arm64.zip` | macOS |
  | 6 | `MultiAISwitcher-1.4.0-mac-x64.dmg` | macOS |
  | 7 | `MultiAISwitcher-1.4.0-mac-x64.zip` | macOS |
  | 8 | `MultiAISwitcher-1.4.0-linux-x64.AppImage` | Linux |
  | 9 | `MultiAISwitcher-1.4.0-linux-x64.tar.gz` | Linux |
  | 10 | `MultiAISwitcher-web.zip` | Web zip |

  Desktop names carry `1.4.0` from `electron/package.json`; the APK
  and web zip keep fixed names and are 1.4.0 by the tag they hang from.
- [ ] Every file downloads completely and is non-trivially sized
      (record sizes; a near-zero file is a failed build, not a
      release). Record SHA-256 checksums of the downloaded files in
      the release notes or a local record — the workflow does not
      generate a checksum file, so do not claim one exists unless you
      add and upload it deliberately.
- [ ] `MultiAISwitcher-web.zip` unzips to `index.html`, `README.md`,
      `LICENSE` and `assets/icons/`, and the unzipped `index.html`
      shows the **v1.4.0** badge and opens without a blank screen.
- [ ] APK identity checked: package
      `com.shahriarrifat.multiaiswitcher`, `versionName 1.4.0`,
      `versionCode 6` (e.g. `apkanalyzer manifest print` / `aapt dump
      badging` if available, otherwise the in-app Settings → Version
      line after install in §6).
- [ ] Release title is `Multi AI Switcher v1.4.0` and the release body
      is the curated [RELEASE_NOTES.md](../RELEASE_NOTES.md) content —
      the workflow sets `generate_release_notes: true`, so replace or
      extend the auto-generated notes; do not publish auto-notes alone
      without the honest limits (unsigned, Google embedded-browser
      limit, per-platform verification status).

## 4. Unsigned-build warnings — verify and keep documented

These warnings are expected; the check is that they match what the
docs promise and that the documented bypass works.

- [ ] **Windows SmartScreen** on the `.exe`: "Windows protected your
      PC" → *More info → Run anyway* installs/launches. (The portable
      `.zip` avoids installing.)
- [ ] **macOS Gatekeeper** on the `.dmg`/app: right-click (or
      Control-click) → *Open* → *Open* again launches it; needed once
      per downloaded build. Confirm the right file per CPU:
      `mac-arm64` = Apple Silicon, `mac-x64` = Intel.
- [ ] **Android**: "install unknown apps" prompt for the
      browser/file manager, and any Play Protect prompt, match the
      FAQ wording; install proceeds for the APK from the official
      Releases page only.
- [ ] **Linux AppImage**: `chmod +x
      MultiAISwitcher-1.4.0-linux-x64.AppImage` then it runs.
- [ ] A "damaged/corrupt" message (different from "unverified
      publisher") is treated as a bad download: re-download and
      re-check size/checksum before blaming the build.
- [ ] README, RELEASE_NOTES and FAQ still explain all of the above —
      never remove the unsigned warning to make the release look
      cleaner. Signing would need paid certificates and a new build.

## 5. GitHub Pages (web version)

Pages is a separate workflow (`.github/workflows/pages.yml`): it
deploys `index.html` + `assets/icons` on pushes to `main` that touch
`index.html`, `assets/**` or the workflow itself, and can also be run
manually. **It follows `main`, not the `v1.4.0` tag.**

- [ ] One-time repo setup done: *Settings → Pages → Build and
      deployment → Source: GitHub Actions*. (Until this is set, do not
      advertise a Pages link as live.)
- [ ] The Pages deploy for the tagged commit is green in Actions.
- [ ] Open the Pages URL in a private window (no login): page loads,
      **v1.4.0** badge visible, no blank screen, ☰ drawer opens,
      Context Vault makes a brief from demo text.
- [ ] Phone-width check on the Pages version: layout usable in
      portrait, no clipped controls, drawer reachable by tap.
- [ ] If `main` later moves past 1.4.0, Pages moves with it — the
      badge on Pages and the `v1.4.0` release assets may then differ,
      and the docs must not claim they are the same build.

## 6. Phone smoke test (Android, real device)

Use demo profiles/text only. Never type a real password anywhere
except the official site's own login page inside a profile, and never
paste a real password/API key into the vault, notes or a bug report.

- [ ] Download `MultiAISwitcher-android.apk` from the Release page on
      the phone, allow "install unknown apps" for the browser/file
      manager, install. Record phone model + Android version: ____
- [ ] First launch: no blank screen; home/drawer renders. Settings
      shows **Version 1.4.0**.
- [ ] Add two profiles (e.g. two services, or two accounts on one
      service). Names/notes/favorite ★ save; search finds them.
- [ ] Open a profile: the **official site** loads inside it; log in
      there only. Switch via ☰ to the other profile and back — each
      keeps its own session, active profile marked ●.
- [ ] **Google sign-in / WebView limit — record what actually
      happens.** Try "Continue with Google" / Gemini in a profile.
      Google may refuse sign-in inside Android WebView ("This browser
      or app may not be secure"). Either outcome is recorded verbatim
      (service, exact message, date) and FAQ/RELEASE_NOTES updated to
      match reality — a block is a documented limit, not a release
      blocker to hide, and never something to "fix" by asking users
      to type Google passwords into another app or page. If blocked,
      confirm the FAQ workarounds are the ones that apply (service's
      own email login, updated Android System WebView, clear profile
      data, or use a regular browser for that account).
- [ ] Clear data on one profile logs only that profile out; deleting
      a profile removes it and its session. Other profiles untouched.
- [ ] PIN lock: set a PIN, lock/unlock works, wrong PIN rejected.
      (Forgot-PIN recovery does not exist by design — see FAQ; do not
      test by locking yourself out of real data.)
- [ ] Home-screen widget + app shortcuts: place widget, tap a
      profile — PIN is still checked first, then the right profile
      opens.
- [ ] Bangla toggle: main labels switch to বাংলা and back; profile
      names/notes/briefs unchanged.
- [ ] Context Vault: paste demo text → make brief → copy; save a
      brief, edit it, version history shows the previous version and
      restore works.
- [ ] Backup export, then import it back on the same phone/platform;
      profiles/vault/library return, and profiles ask for login again
      (backups never contain cookies/sessions/passwords/PIN). Keep the
      exported file private and delete the test copy afterwards.
- [ ] Note anything slow, blank, clipped or crashing with exact steps.
      Performance/accessibility claims still need
      [PERFORMANCE.md](PERFORMANCE.md) / [ACCESSIBILITY.md](ACCESSIBILITY.md)
      measurement — this smoke test alone does not fill those tables.

## 7. Desktop + web smoke tests

Tick only platforms actually run; leave the rest honestly unticked and
say so in the release notes.

- [ ] **Windows** (record version): installer + portable zip both
      launch past SmartScreen (§4); installed-version line shows
      1.4.0; add/switch profiles; official-site login attempt result
      recorded (Google-in-Electron may be blocked, same limit as §6);
      tray/menu works; auto-launch is **off by default** and only
      turns on by explicit toggle; update check reports read-only and
      downloads nothing silently.
- [ ] **macOS** (record chip + version, arm64/x64 file used):
      Gatekeeper right-click → Open works; same profile/switch/login
      checks; auto-launch opt-in behaves; tray/menu works.
- [ ] **Linux** (record distro): AppImage (`chmod +x`) and tar.gz
      build launch; same profile/switch checks. (No auto-launch
      login-item setting on Linux — docs must keep saying so.)
- [ ] **Web** (Pages and/or unzipped `MultiAISwitcher-web.zip`):
      v1.4.0 badge, drawer, vault brief, prompt library, PIN lock,
      backup export/import; profile opens the official site in a new
      tab and the shared-browser-login limit is as documented; web UI
      English-only, own Bangla text still works.
- [ ] Desktop Wave6 parity pass: getting-started checklist shows,
      auto-detects, hides and returns via welcome-tour replay; global
      search ranks multi-word results, recent searches appear/clear and
      a secret-looking query is not remembered; vault pin/sort/
      duplicate/word count; prompt favorite/favorites-only/sorts and
      remembered `{{variable}}` values; stats insights + counts-only
      CSV download; backup export contains none of the device-local
      search/variable/checklist state.
- [ ] Keyboard basics on web/desktop: ☰ drawer reachable, `Ctrl+K`
      search, `Ctrl+1`–`Ctrl+9` switch (desktop), Esc closes dialogs,
      focus visible. (Full audit: [ACCESSIBILITY.md](ACCESSIBILITY.md).)

## 8. Publish gate

- [ ] §0–§3 fully ticked; §4–§7 ticked for every platform the release
      notes claim as verified, and explicitly unticked/“unverified”
      for the rest.
- [ ] Release body = curated RELEASE_NOTES content with honest limits
      intact; download links work logged-out; asset count is 10 (§3).
- [ ] README download table names the real 1.4.0 files; Pages link
      advertised only if §5 passed.
- [ ] Maintainer explicitly approves publishing. (This checklist
      being complete is evidence, not approval by itself.)

## 9. After publishing

- [ ] Re-open the public Release page logged-out and re-download one
      asset per platform family (APK, one desktop installer, web zip)
      to confirm the public copies are the verified ones.
- [ ] Update README / RELEASE_NOTES / FAQ verification status to match
      what actually passed (platform, device/OS, date) — and only
      that. Fill [PERFORMANCE.md](PERFORMANCE.md) artifact-size rows
      (APK/installer sizes) from the real assets; leave unmeasured
      runtime numbers as Data unavailable.
- [ ] Record the sign-off below. If a serious defect is found after
      downloads: say so in the release notes immediately, fix forward
      as a new patch version — do not silently replace 1.4.0 assets.

## Sign-off record

| Item | Result | Tester | Date | Device / OS |
| --- | --- | --- | --- | --- |
| Tests (`tests/*.test.js` + electron) | 186/186 + 26/26 pass (local QA, incl. desktop Wave6 parity) | Muse QA | 2026-12-29 | VM (no device) |
| CI dry-run (artifacts only) | — | — | — | — |
| Tag `v1.4.0` + Release workflow | — | — | — | — |
| 10 assets verified from Release page | — | — | — | — |
| GitHub Pages | — | — | — | — |
| Phone smoke test (incl. Google WebView result) | — | — | — | — |
| Windows smoke test | — | — | — | — |
| macOS smoke test | — | — | — | — |
| Linux smoke test | — | — | — | — |
| Web smoke test | — | — | — | — |

Until a row is filled in, its honest status is **not done / Data
unavailable** — not "probably fine".

# Multi AI Switcher — FAQ & Troubleshooting

For Multi AI Switcher **1.4.0** (web, Android and desktop). Builds are
unsigned, Google sign-in may be blocked inside embedded browsers, and
CI/device verification of the 1.4.0 features is still pending — several
answers below are exactly those limits, stated plainly.

Quick answers first, then the three problems people actually hit:
[Google sign-in blocked](#google-sign-in-says-this-browser-or-app-may-not-be-secure),
[sessions expiring](#i-keep-getting-logged-out--my-session-expired), and
[unsigned-build warnings](#windows--macos--android-warns-me-about-the-app-is-it-safe).

## Basics

### Does the app store my passwords?

No. There is no password field anywhere in the app, and no password or
token storage. You log in on the official website inside each profile;
the app stores only profile names, which service each profile opens, and
local extras you create yourself (notes, favorites, briefs, prompts) —
locally on your device. See the security model in
[USER_GUIDE.md](USER_GUIDE.md#4-security-model).

### Which version am I on, and where do I get 1.4.0?

Web shows a **v1.4.0** badge by the title; Android shows
**Version 1.4.0** in *PIN & settings*; desktop shows
**Installed version: 1.4.0** in the Updates section. Downloads are on
the project's GitHub Releases page (no login needed): Android
`MultiAISwitcher-android.apk`, Windows/macOS/Linux installers named
`MultiAISwitcher-1.4.0-…`, and `MultiAISwitcher-web.zip` for the web
version. Only download from that official page — builds are unsigned,
so the warnings below are expected, and a file from anywhere else is
not verifiable. Maintainers verify all 10 release assets against
[RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) before publishing.

### How many accounts can I add?

As many profiles per service as you want on desktop and web. Android
supports up to **8 profiles total** in this version (8 isolated process
slots). If you need a ninth on Android, delete or reuse a profile you no
longer use — deleting wipes that profile's session.

### Why does the web version show the same account in every profile?

Browsers don't let a web page isolate logins per "profile", so the web
version opens the official site in a new tab and shares your browser's
login. It is a launcher + Context Vault. For true separate sessions, use
the desktop or Android app.

### Can this multiply my free quota or bypass limits?

No — and it is not built to. It switches between **your own** accounts.
Creating fake accounts or evading a service's limits can get accounts
banned; each service's terms still apply.

### Where is my data? Can I back it up?

On your device only. Every platform can export/import a backup JSON
(profile metadata incl. notes/favorites, vault briefs, prompt library
and settings — never cookies, sessions, passwords or the PIN), so after
importing you log in again on the official sites. Backup formats are
**per-platform**: import a backup on the same platform (web/Android/
desktop) that exported it; a file from another platform, a prompt pack,
or a vault-only JSON will be rejected as "not a valid backup" rather
than half-imported. Keep exported files private: they contain your
notes and whatever context you pasted.

### Are my recent searches / prompt variable values stored or backed up?

Only on the device, and never in a backup. A search is remembered only
when you act on it (open a result), the list is capped, *Clear history*
empties it, and a query that looks like a password or key is never
stored. The same goes for `{{variable}}` values you fill in when
copying a prompt: remembered locally for next time, secret-looking
values dropped, and neither recent searches, variable values nor
getting-started checklist progress are included in a backup export —
importing a backup does not overwrite them either. The stats CSV
export is counts only (`date,opens,switches`), with no profile data.

### I forgot my app PIN (Android / web). Can you recover it?

No — only a salted PBKDF2 hash of the PIN is stored, so
neither the app nor anyone else can read the PIN back. The PIN is a
local UI lock, not account security: your AI accounts themselves are
protected by their own passwords. If you are locked out on Android,
clearing the app's data (or reinstalling) removes the PIN — but also
removes profiles, sessions, and saved briefs on that phone, so export a
backup first if you still can, and expect to log in to each profile
again. On web, clearing the site's browser data does the same to the
web profiles/vault on that device.

## Google sign-in says "This browser or app may not be secure"

This is the most common issue, and it is Google's policy, not a bug in
your password. Google sometimes refuses sign-in inside embedded browsers
(Android WebView, Electron) because it cannot verify the browser the way
it can with Chrome. Gemini and "Continue with Google" buttons on other
services are the usual places it appears.

On Android, a hint banner appears when Google sign-in loads, and the
🌐 button in a profile opens the official site in your system browser.
Note honestly: logging in in the browser uses the browser's session —
it does **not** sign in the isolated profile in this app.

Try, in order:

1. **Retry once in the same profile.** The block can be intermittent,
   especially right after installing or after a long break.
2. **Use the service's own login instead of Google**, if it offers one
   (email + password, or an email sign-in link/code on the official
   page). Email-code login avoids the Google embedded-browser check
   entirely.
3. **Check the basics:** correct date/time on the device (automatic
   time on), a stable connection, and no VPN exit that Google is
   challenging. Complete any "verify it's you" step Google shows.
4. **Update the app / WebView.** On Android, update *Android System
   WebView* and Chrome from the Play Store; an old WebView triggers
   more blocks. On desktop, use the latest Multi AI Switcher release.
5. **Clear that profile's data and log in fresh** (☰ → profile →
   Clear data). A half-finished login can leave a session Google keeps
   rejecting. This logs that profile out completely; other profiles
   are untouched.
6. **Accept the limit for that account.** If Google still refuses, that
   profile cannot sign in embedded — use your regular browser for that
   account. No switcher app can honestly promise every Google login
   will work inside an embedded browser, and apps that claim to bypass
   this are exactly the ones you should not type a password into.

Never work around this by typing your Google password into some other
app, page, or "login helper". The only safe place for it is Google's own
sign-in page.

## I keep getting logged out / my session expired

Sessions belong to the service, not the app. Muse, ChatGPT, Claude and
Gemini each expire logins on their own schedule. Common causes:

- **Time and inactivity.** Long gaps between uses are the #1 reason.
  Just log in again in that profile; your other profiles are unaffected.
- **Password change, security check, or new-device challenge** on the
  account. The service invalidates old sessions on purpose.
- **You cleared data, deleted/recreated the profile, or changed its
  service** (desktop clears the login when a profile's service changes).
- **Android storage pressure / app data cleared** by the system or a
  cleaner app. Avoid "cleaner" apps wiping Multi AI Switcher's data.
- **The same account signed in elsewhere** and the service limiting
  concurrent sessions.

What helps: log in again (it should then stick), keep the device clock
on automatic, and don't clear data unless a session is actually broken.
What doesn't exist: a setting to make sessions never expire — that is
the service's decision, and faking it would mean handling your tokens,
which this app deliberately never does.

### A profile shows the wrong account

That profile's session belongs to whoever logged in there last. Clear
that profile's data, then log in with the intended account. Rename
profiles clearly (`Claude — Personal`, `Claude — Study`) so this is easy
to spot. On the web version this is expected — all profiles share your
browser login (see above).

## Windows / macOS / Android warns me about the app. Is it safe?

The builds are **unsigned**: signing certificates cost money, and this
is a free open-source app, so operating systems warn on first launch.
A warning means "we can't verify the publisher", not "this is malware" —
but you should still only run files you downloaded from the project's
official Releases page, and build from source if you prefer.

- **Windows SmartScreen** ("Windows protected your PC"): click
  **More info → Run anyway**. This appears for the NSIS installer;
  the portable `.zip` avoids installing altogether.
- **macOS Gatekeeper** ("cannot be opened because the developer cannot
  be verified"): right-click (or Control-click) the app → **Open** →
  **Open** again in the dialog. Needed once per downloaded build. Pick
  the right file: `mac-arm64` for Apple Silicon, `mac-x64` for Intel.
- **Android** ("install unknown apps" / Play Protect): the APK is
  debug-signed and installed outside the Play Store, so allow installs
  for your browser/file manager when prompted. Only do this for the APK
  from the official Releases page.
- **Linux AppImage** won't start: make it executable first —
  `chmod +x MultiAISwitcher-*-linux-x64.AppImage` — then run it.

If a warning ever says the file is *damaged* or *corrupt* (different
from "unverified publisher"), re-download it; a truncated download is
the usual cause.

## Context Vault problems

### Sections are empty or lines landed in the wrong section

The brief builder is rule-based and English-keyword based; it extracts,
it does not understand. Fix it by labelling lines before you make the
brief — `Goal:`, `Decision:`, `Next:`, `Blocked:`, `Open question:`,
`Files:`, `Links:` always land correctly, in any language. Templates
with the right labels are in [VAULT_TEMPLATES.md](VAULT_TEMPLATES.md).
The brief is editable before copying, and your full pasted context is
always included at the end (unless truncated by the length cap, which
is marked in the brief).

### My Bangla next-steps collapsed into one bullet

That was a bug: dedupe normalisation used to keep only letters `a–z`
and digits, so several pure-Bangla items in the same section looked
identical and collapsed into one. Dedupe is Unicode-aware now, so
distinct Bangla items all survive with no numbering needed, while true
duplicates still collapse. Your original lines are in the brief's FULL
CONTEXT either way. (Pinned by tests in `tests/vault-brief.test.js`.)

### Does redaction guarantee no secret leaks into a brief?

No. It redacts obvious shapes — `password: …`, `api_key = …`,
`Bearer …`, and known key formats (`sk-…`, `ghp_…`, `AKIA…`, …) — as a
safety net. A secret written in an unusual format can slip through.
Never paste passwords, API keys, or login codes into the vault; if you
did, rotate that secret. Always read the brief before pasting it into
another account.

### Where is the Bangla (বাংলা) interface?

Desktop and Android have a Bangla toggle for the main interface labels
(English is the default; your profile names, notes, briefs and prompts
stay exactly as you wrote them). The **web UI is English-only in
1.4.0** — but your own Bangla text works everywhere on web too,
including vault briefs: distinct Bangla bullets are kept, and explicit
labels (`Goal:`, `Next:`, `Blocked:`) extract Bangla values reliably.

### The brief was truncated

Briefs are capped at 6,000 characters by default. The full context is
truncated first (with a marker saying the original length), then
bullets are dropped from the longest sections — structured sections
outlive raw paste. Paste less, or split a huge handover into two
briefs.

## Still stuck?

- Re-read the relevant part of [USER_GUIDE.md](USER_GUIDE.md) — most
  "bugs" are the honest limits in §5.
- Check you are on the latest release, and note your platform, the
  service, and the exact error text before asking for help.
- Never share your password, login codes, cookies, or an exported
  vault JSON when asking for help. Nobody legitimate needs them.

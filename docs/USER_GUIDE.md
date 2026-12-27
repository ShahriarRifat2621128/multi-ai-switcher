# Multi AI Switcher — User Guide

Multi AI Switcher **1.3.0** (web, Android and desktop all ship as 1.3.0)
keeps your own **Muse, ChatGPT, Claude and Gemini**
accounts one tap apart, without ever asking for a password. This guide
covers switching, moving a conversation between accounts with Context
Vault, the security model, and the honest limits. Builds are unsigned,
Google sign-in may be blocked inside embedded browsers, and CI/device
verification of the 1.3.0 features is still pending — see §5.

> Short version: add a profile → log in on the official site inside that
> profile → switch from the ☰ menu. To continue a chat in another account,
> paste it into Context Vault, make a brief, and paste the brief as the
> first message in the other profile.

## 1. Concepts

| Term | Meaning |
| --- | --- |
| **Profile** | A named slot for one account on one service, e.g. "Muse — Personal" or "ChatGPT — Study". A profile has no password; it just remembers that service's login session, separately from every other profile. |
| **Service** | One of the four official sites: Muse (muse.ai), ChatGPT (chatgpt.com), Claude (claude.ai), Gemini (gemini.google.com). |
| **Context Vault** | A local tool that turns pasted conversation text into a clean "transfer brief" you can carry into another profile. |
| **Transfer brief** | The structured summary the vault builds: goal, decisions, files, links, next steps, blockers, open questions, plus your full pasted context. |

You can have several profiles per service (two Muse accounts, three
ChatGPT accounts, …). Desktop and web allow as many as you want; Android
supports up to **8 profiles** in this version.

## 2. Switching accounts, step by step

### Add a profile

1. Open the **☰ menu** (top-left).
2. Choose **Add profile** (wording may vary slightly by platform).
3. Pick the service and type a name you will recognise later, e.g.
   `Claude — Work`. **No password is asked — there is no password field
   anywhere in the app.**
4. Save. The profile appears in the ☰ list.

### Log in (once per profile)

1. Tap/click the profile. The **official website** loads inside that
   profile's isolated session.
2. Log in there exactly as you would in Chrome — including Google
   sign-in, email codes, or two-factor prompts. The app never sees what
   you type; the login happens between you and the official site.
3. That profile now stays logged in until you clear its data, delete it,
   or the service itself expires the session.

### Switch

- Tap/click **☰**, then the profile you want. The active profile is
  marked **●**.
- On desktop you can also use the keyboard: `Ctrl+1` … `Ctrl+9` switch to
  a profile (`Cmd` on macOS), `Ctrl+K` searches profiles, `Ctrl+B`
  toggles the menu.
- Switching never logs anything out. Each profile keeps its own cookies
  and session, so two accounts on the same service never mix.

### Edit, clear, delete

- **Edit** renames a profile. On desktop, changing a profile's *service*
  clears its saved login first, so one service's session can never carry
  into another.
- **Clear data** wipes that profile's cookies/session completely — the
  profile stays, but you will log in again next time. Use this when a
  session looks wrong, expired, or you want a clean start.
- **Delete** removes the profile *and* wipes its session.

### Platform differences that matter

| | Web | Desktop (Windows/macOS/Linux) | Android |
| --- | --- | --- | --- |
| Session isolation | ❌ Browsers don't allow it — profiles open the official site in a new tab and share your browser's login | ✅ Separate session partition per profile | ✅ Separate process + WebView data per profile |
| Profile limit | Unlimited (but shared login) | Unlimited | 8 |
| Keyboard shortcuts & macros | Macros (custom shortcuts) | `Ctrl/Cmd+1–9`, `Ctrl/Cmd+K`, `Ctrl/Cmd+B`, plus macros | — |
| App PIN lock | Optional; only a salted PBKDF2 hash of the PIN is stored | — | Optional; only a salted PBKDF2 hash of the PIN is stored |
| Interface language | English only in 1.3.0 (your own Bangla text works everywhere) | English default, বাংলা (Bangla) toggle for main labels | English default, বাংলা (Bangla) toggle for main labels |
| Prompt packs (JSON export/import) | ✅ | ✅ | ✅ |
| Home-screen widget / shortcuts | — | — | ✅ (PIN still checked first) |
| Auto-launch at login | — | Opt-in, off by default (Windows/macOS packaged builds) | — |

The web version is best as a launcher + vault. For true multi-account
switching, use the desktop or Android app.

## 3. Context Vault: move a conversation to another account

Switching accounts normally loses the thread. Context Vault fixes that
without touching anyone's session: **you** copy the text, the app tidies
it locally, **you** paste it into the next account.

### Step by step

1. **In the old profile**, select and copy the important part of the
   conversation (or ask that AI for a summary first, then copy it).
   Include decisions, file names, links, and what is still pending —
   the brief can only carry what you paste.
2. **Open Context Vault** in Multi AI Switcher and paste the text.
   Optionally pick a starter template first (web version: bug fix,
   continue coding, study, writing) and fill its fields — or paste a
   template from [VAULT_TEMPLATES.md](VAULT_TEMPLATES.md), which has
   more: research, business, exam revision, project handoff, and more.
3. Tap **Make transfer brief**. The app builds the brief on your device:
   goal/topic, key decisions, files, links, next steps, blockers, open
   questions, then your full context. Repeated lines are deduped, the
   brief is length-capped (6,000 characters by default), and obvious
   passwords/API keys in your paste are redacted automatically.
4. **Read the brief and edit it.** The builder is rule-based, not an AI:
   it extracts and tidies, it does not understand. Fill any placeholder
   like `- (add decisions)`, delete anything wrong or private.
5. Tap **Copy brief**, switch to the other profile (another Muse
   account, ChatGPT, Claude…), start a new chat, and paste the brief as
   the **first message**. Add one line of your own, e.g. "Continue from
   this brief — start with the next steps."
6. Optionally **save** the brief in the vault (editing a saved brief
   keeps the last 20 versions, with restore — and a line diff on web and
   desktop), and export/import briefs as JSON or Markdown. On the web
   version you can also import a chat export file (.txt/.md/.json) into
   the vault box instead of pasting.
7. **Back up the whole app** from Settings: profile metadata (names,
   services, groups, tags, notes, favorites), vault briefs and
   library/settings — never cookies, sessions, passwords or the PIN —
   so after importing you log in again on the official sites. Backup
   files are **per-platform**: import a backup on the same platform
   (web/Android/desktop) that exported it. Keep the file private; it
   contains your notes and briefs.

### Make the brief better (30 seconds that pay off)

- **Label lines explicitly.** `Goal:`, `Decision:`, `Next:`, `Blocked:`,
  `Open question:`, `Files:`, `Links:` always land in the right section,
  in any language. Unlabelled English lines are classified by keywords;
  unlabelled Bangla/Banglish lines mostly land in the goal or full
  context only.
- **Checkboxes work:** `- [x] Login screen` becomes a decision (done
  work), `- [ ] Add export` becomes a next step.
- **Bangla bullets work as-is.** Dedupe is Unicode-aware, so several
  distinct pure-Bangla items in the same section all survive — no
  numbering needed (numbering still works if you like it). Only true
  duplicates collapse. The full context at the end of the brief always
  keeps your original lines either way.
- **Never paste a password, API key, or login code.** Redaction catches
  obvious shapes (`password: …`, `sk-…`, `ghp_…`, `Bearer …`), but it is
  a safety net, not a guarantee — a secret written in an unusual format
  can slip through. If you pasted one by accident, rotate it.
- **Shorter paste, sharper brief.** Paste the decisions and current
  state, not the whole chat history. If the brief hits the length cap,
  the full context is truncated first (you will see a marker saying so)
  and the structured sections survive.

## 4. Security model

Why this is safer than the "multi account" apps from reels: those ask you
to log in inside *their* app, so your password/session passes through
code you cannot see. This app is built the opposite way:

- **No account-password fields anywhere**, on any platform. There is no login
  form in this app.
- **No password/token storage.** The app stores only the profile names
  you choose, which service each profile opens, and local extras you
  create yourself (notes, favorites, briefs, prompts, macros, usage
  counts) — all locally on your device.
- **Official login pages only.** Opening a profile loads the real
  website and you log in there. The app never sees what you type.
- **Isolated profiles.** Each profile gets its own session storage, so
  cookies and logins never mix: a separate session partition per profile
  on desktop, its own process and WebView data directory on Android.
- **Official-host allowlist (desktop + Android).** A profile page can only navigate
  to that service's official hosts (plus the identity-provider hosts its
  official login page redirects to, e.g. `accounts.google.com`). Other
  links open in your system browser instead.
- **Hardened desktop shell.** The local UI runs with context isolation,
  no Node integration, and sandboxing. Profile web pages get no preload
  and no Node access at all.
- **Android:** backups are disabled (`allowBackup=false`, so sessions
  can't be exported via backup) and traffic is HTTPS only. The optional
  app PIN (Android and web) is stored only as a salted PBKDF2 hash,
  with a wrong-attempt cooldown, and is never included in a backup export.
- **Vault is local and user-initiated.** Briefs are built on-device from
  text you paste. The app never scrapes chats, passwords, cookies, or
  sessions. An exported JSON is your own backup file — keep it safe,
  because it contains whatever context you pasted.

What this does **not** protect against: malware on your device, someone
with your unlocked phone/computer, a weak password on the account
itself, or you pasting a secret into a brief and sending it. Use strong
passwords and two-factor authentication on each account.

## 5. Honest limits

- **Some official sites may block or limit sign-in inside an embedded
  browser** (Android WebView / Electron). Google sign-in is the most
  common case ("This browser or app may not be secure"). If a login
  fails in the app, that profile needs your regular browser instead —
  no app can honestly promise every login will work embedded. See
  [FAQ.md](FAQ.md) for workarounds.
- **Sessions expire.** Services log you out on their own schedule
  (security checks, password changes, long inactivity). That is the
  service, not the app — just log in again in that profile.
- **Own accounts only.** This does not create fake accounts, multiply
  free quota, or bypass any service's limits. Doing that can get
  accounts banned; each service's terms still apply to your accounts.
- **Unsigned builds.** Desktop and Android builds are unsigned (no paid
  developer certificates), so Windows SmartScreen / macOS Gatekeeper
  warn on first launch and Android asks you to allow installs. The
  [FAQ](FAQ.md) explains each warning and how to verify what you
  downloaded. Build from source if you prefer.
- **Android: maximum 8 profiles** in this version (8 process slots).
- **Web version cannot isolate sessions** — profiles there share your
  browser's login (see the table in §2).
- **The vault brief builder is rule-based and English-keyword based.**
  It extracts and tidies; it does not summarise or understand. Explicit
  labels are the reliable path for Bangla/Banglish pastes, and the
  brief stays editable before copying. Details and extraction rules:
  [VAULT_TEMPLATES.md](VAULT_TEMPLATES.md).
- **1.3.0 is in code, not yet device-verified.** CI/device verification
  is pending: automated tests cover the vault brief/redaction, version
  diff, prompt-pack schema, backup validation and version consistency,
  but login flows, the Android widget, desktop auto-launch and the
  installers still need a real CI release build and physical-device
  pass. Performance/accessibility numbers are Data unavailable until
  measured.

## 6. Check your version

Every platform ships as **1.3.0**. Web shows a **v1.3.0** badge by the
title (and in the footer); Android shows **Version 1.3.0** in
*PIN & settings*; desktop shows **Installed version: 1.3.0** in the
Updates section. If yours shows anything else, download the current
build from the Releases page — no login needed — and expect the
unsigned-build warning for your platform (see [FAQ.md](FAQ.md)).

## 7. Where to go next

- [VAULT_TEMPLATES.md](VAULT_TEMPLATES.md) — copy-paste vault templates
  (coding bug, study, writing, research, business, exam revision,
  project handoff) and the brief format spec.
- [PROMPT_LIBRARY.md](PROMPT_LIBRARY.md) — original starter prompts to
  use in any profile, including "summarise this chat for transfer".
- [FAQ.md](FAQ.md) — Google sign-in blocks, expired sessions, unsigned
  build warnings, and other troubleshooting.
- Maintainers: [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) — the
  v1.3.0 tagging/publishing gate (CI, Pages, asset verification,
  smoke tests).

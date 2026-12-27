# Screenshots — needed shots

No screenshots live here yet, and none should be faked: every image in this
folder must be a real capture of the real **1.3.0** app, taken on the
platform named (note the version in the commit/PR description; builds are
unsigned and CI/device verification is pending, so a shot also proves that
platform's build actually ran). Until then the README and release notes
ship without screenshots — that is better than a mockup that promises a UI
the build does not have.

## Rules for every shot

- **Demo data only.** Profile names like "Muse — Personal", "ChatGPT —
  Study". Never a real account name, email, chat, note or brief. If a
  service page is visible, it must be a logged-out official page or a
  throwaway demo account — never a personal conversation.
- **No secrets in frame.** No passwords, PINs, tokens, or notification
  banners. Turn on Do Not Disturb / hide notifications first.
- Matte black theme as shipped; no filters, no device-frame mockups that
  hide the real UI. Cropping to the app window is fine.
- PNG, sRGB. Web/desktop: capture at 2× if possible, width ≥ 1280px.
  Android: native resolution, portrait.
- File name = the name in the table below, exactly, so docs can link them
  before/after they exist without renaming churn.
- Note device/browser + app version in the commit/PR description, and
  re-shoot after any UI change that makes a shot stale. A stale screenshot
  is worse than none.

## Shot list

| File | Platform | What it must show |
| --- | --- | --- |
| `web-home.png` | Web | Profile grid with 4 demo profiles (one per service), active profile marked ●, one ★ favorite |
| `web-drawer.png` | Web | ☰ switcher drawer open over the grid |
| `web-vault.png` | Web | Context Vault with a demo paste turned into a transfer brief (goal/decisions/next steps visible) |
| `web-vault-history.png` | Web | Brief version history with a line diff between two versions |
| `web-prompt-library.png` | Web | Prompt & snippet library with 3–4 demo prompts, tags visible |
| `web-prompt-packs.png` | Web | Prompt packs export/import section |
| `web-macros.png` | Web | Keyboard macros settings with one custom macro |
| `desktop-bangla.png` | Electron | Same home screen after the বাংলা toggle (main labels in Bangla, profile names unchanged; web UI is English-only in 1.3.0) |
| `web-stats-streak.png` | Web | Stats section with day streak and opens (demo numbers) |
| `web-mobile.png` | Web (phone) | Home + drawer on a narrow viewport, no clipped controls |
| `desktop-home.png` | Electron | Desktop shell, drawer open, demo profiles |
| `desktop-profile-open.png` | Electron | A profile open on its official site (logged-out page), shell drawer visible |
| `desktop-settings.png` | Electron | Settings incl. auto-launch / tray options as shipped |
| `android-home.png` | Android | Profile list, matte black, demo profiles |
| `android-drawer.png` | Android | Switch drawer open inside a profile |
| `android-widget.png` | Android | Home-screen widget with demo profiles (crop to widget + a little wallpaper) |
| `android-vault.png` | Android | Context Vault brief on Android |
| `android-pin.png` | Android | PIN lock screen (empty PIN field) |

## Status

All 18 shots: **not yet taken — Data unavailable.** They need a running
build on each platform (web is capturable now; Electron/Android need the
CI/device verification that is still pending — see
[../../RELEASE_NOTES.md](../../RELEASE_NOTES.md)).

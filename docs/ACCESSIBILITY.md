# Accessibility audit checklist

Target: **WCAG 2.2 AA** for the app's own UI (web `index.html`, Electron
renderer, Android shell). The official service pages loaded inside profiles
(Muse / ChatGPT / Claude / Gemini) are third-party sites — their
accessibility is theirs, not something this app can fix or claim.

> **Status: checklist, not a passed audit (1.4.0).** Nothing below has been
> verified with a screen reader or on a device yet, and CI/device
> verification is pending. Tick an item only after testing it the way the
> "How to check" column says, and note the platform + date. Until then the
> honest claim is "designed with these in mind", not "accessible".
> The v1.4.0 phone/desktop smoke tests in
> [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) (§6–§7) check basic
> keyboard/tap reachability only — passing them does not tick any item
> below. Record real audit results in the log at the bottom.
> Platform note: the Bangla UI toggle exists on desktop and Android in
> 1.4.0; the web UI is English-only, so language-switch items apply to
> desktop/Android (user-written Bangla text must still render correctly
> everywhere).

## How to run the audit

| Surface | Tools |
| --- | --- |
| Web | Keyboard only (Tab / Shift+Tab / Enter / Space / Esc / arrows), Chrome DevTools Lighthouse accessibility audit, axe DevTools, NVDA + Chrome or VoiceOver + Safari, 200% / 400% zoom |
| Electron | Same as web (it is a Chromium renderer) + OS high-contrast / forced-colors mode on Windows |
| Android | TalkBack, Switch Access, font size set to largest, display size set to largest, Accessibility Scanner app |

Record results in the table at the bottom: platform, tester, date, tool,
pass/fail per section. A Lighthouse score alone is **not** an audit — it
catches maybe a third of WCAG issues and none of the keyboard-flow ones.

## 1. Keyboard & focus (web / Electron)

- [ ] Every action reachable by keyboard: ☰ drawer, add/edit/delete profile,
      favorite star, search (`Ctrl+K`), vault (paste → make brief → copy →
      save), prompt library, prompt-pack import/export (web/desktop),
      macros settings (web/desktop), Bangla toggle (desktop/Android),
      stats, help (`?`), getting-started checklist steps + hide/reshow,
      global-search recent-search chips + clear history, vault
      pin/sort/duplicate, prompt favorite/sort/favorites-only.
- [ ] Visible focus indicator on every focusable element against the matte
      black background (not removed by `outline: none` anywhere).
- [ ] Focus order matches visual order; drawer and dialogs trap focus while
      open and return focus to the opener on close (Esc included).
- [ ] No keyboard trap outside an open dialog.
- [ ] Keyboard macros/shortcuts do not fire while typing in a text field,
      and a macro can never shadow a browser/OS critical shortcut
      (the app already rejects those — verify it).
- [ ] Skip link ("Skip to profiles") is first in tab order and works.
- [ ] `Ctrl+1`–`Ctrl+9` / `1`–`9` switching has a non-shortcut equivalent
      (the drawer) — shortcuts are an accelerator, never the only way.

## 2. Screen readers & semantics

- [ ] All icon-only controls have accessible names (☰, ★ favorite, ✕ close,
      language toggle announces "Switch interface language to Bangla" /
      back to English).
- [ ] Toggle states are exposed (`aria-pressed` / `aria-expanded` on drawer,
      filter chips, favorite, language toggle) and update when toggled.
      Checklist progress is a labelled `progressbar` with
      `aria-valuenow` matching the visible done/total count.
- [ ] Dialogs use native `<dialog>` or `role="dialog"` + `aria-labelledby`;
      opening one announces its title.
- [ ] Toasts/status changes (brief copied, profile saved, streak updated)
      are in an `aria-live` region and announced once, not repeatedly.
- [ ] Form fields (profile name, notes, PIN, search, prompt title/body) have
      real `<label>`s; placeholders are never the only label.
- [ ] Headings form a sane outline (one `h1`, sections in order); lists of
      profiles/prompts are real lists or have list semantics.
- [ ] Decorative emoji/icons are `aria-hidden`; meaningful ones (★, ● active)
      have text equivalents ("favorite", "active profile").
- [ ] Language switch sets `lang="bn"` (and back to `lang="en"`) so screen
      readers change pronunciation; user-written text is left untouched.
- [ ] Android: every tappable view has a `contentDescription`; the widget
      rows are readable by TalkBack; PIN pad keys announce their digit.

## 3. Visual

- [ ] Text contrast ≥ 4.5:1 (≥ 3:1 for large text) on `#0A0A09` and on
      charcoal cards — check muted/secondary text and the soft-green accent
      specifically, they are the usual failures on matte black.
      (Static guard: `tests/theme-contrast.test.js` pins the shared
      web/Android/Electron/widget tokens and computes every text pair
      ≥ 4.5:1 and control boundaries ≥ 3:1, plus 360px layout rules.
      That is a regression guard, not a device audit — this box stays
      unticked until checked on a real device/screen reader.)
- [ ] Non-text contrast ≥ 3:1 for focus rings, input borders, star/active
      indicators, chart/stat elements.
- [ ] Information is never color-only: active profile has ● + text, favorite
      has ★ + label, errors have text, not just a red border.
- [ ] Usable at 200% zoom and 320px width without horizontal scrolling or
      clipped controls (phone portrait included).
- [ ] Text survives largest Android font/display size without overlap.
- [ ] `prefers-reduced-motion` disables drawer/card animations; no flashing
      content (nothing above 3 flashes/second — should be trivially true).
- [ ] Windows forced-colors / high-contrast mode: controls still visible
      and distinguishable in Electron.

## 4. Touch & motor (Android / web on phone)

- [ ] Touch targets ≥ 44×44 CSS px (web) / 48×48 dp (Android), including
      star, drawer rows, widget rows, dialog close buttons.
- [ ] Edge-swipe drawer gesture has a button equivalent (the ☰) and does
      not fight the system back gesture.
- [ ] No action requires a precise gesture, long-press only, or timing
      (double-tap to open must also work as a single tap on a button).
- [ ] PIN entry works with TalkBack and Switch Access; wrong-PIN feedback
      is not color-only.

## 5. Cognitive & content

- [ ] Error messages say what happened and what to do next, in plain
      language, in both English and Bangla UI modes.
- [ ] Destructive actions (delete profile, clear data, restore old brief
      version) ask for confirmation and name the profile/brief affected.
- [ ] Notes field warns "never write a password here" (already in the
      placeholder — verify it is also readable by screen readers).
- [ ] Stats/streaks are explained in text ("counts only, on this device"),
      not just numbers with emoji.
- [ ] Help/shortcuts dialog is reachable and readable without a mouse.

## Audit log

| Date | Platform | Tester | Tools | Result |
| --- | --- | --- | --- | --- |
| — | — | — | — | Not yet audited. Data unavailable. |

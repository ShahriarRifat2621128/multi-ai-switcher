# Performance budgets & profiling

Budgets for the **1.4.0** app's **own UI** (web, Android and desktop all
ship as 1.4.0). Pages loaded inside profiles are the
official Muse / ChatGPT / Claude / Gemini sites — their weight and speed are
theirs; this app only controls its shell, drawer, vault and library.

> **Honest status: no runtime measurements exist yet, and CI/device
> verification is pending.** Every "measured" cell below says **Data
> unavailable** until someone profiles on real hardware and fills it in
> with device, date and method. File sizes are the only numbers measured
> so far (they are facts about the repo, not about runtime speed, and
> they change as code lands — re-measure before quoting). Do not quote
> budget numbers as results. Note the profile pages themselves are
> embedded browsers: Google sign-in may be blocked there (see FAQ),
> which is a login limit, not a performance number.

## Measured so far (repo facts, 2026-12-28)

| File | Size |
| --- | --- |
| `index.html` (whole web app, single file) | 157,826 bytes (~44.9 KB gzipped) |
| `electron/renderer/app.js` | 129,746 bytes |
| `electron/renderer/styles.css` | 16,304 bytes |
| `electron/main.js` | 87,150 bytes |

Re-check with `wc -c` before quoting; these grow as features land.

## Budgets (targets to verify against, not results)

### Web (`index.html`, GitHub Pages / local file)

| Metric | Budget | Measured |
| --- | --- | --- |
| HTML file size (uncompressed) | ≤ 250 KB | ~158 KB (see above) |
| HTML gzipped | ≤ 80 KB | ~44.9 KB (see above) |
| External requests on first load | 0 (single file, no CDN/fonts) | Data unavailable |
| First Contentful Paint, mid-range Android, 4G | ≤ 1.5 s | Data unavailable |
| Largest Contentful Paint | ≤ 2.5 s | Data unavailable |
| Interaction to Next Paint (drawer open, profile switch tap) | ≤ 200 ms | Data unavailable |
| Cumulative Layout Shift | ≤ 0.1 | Data unavailable |
| Drawer open animation | 60 fps, no long task > 50 ms | Data unavailable |
| Vault brief generation, 50 KB paste | ≤ 100 ms on mid-range phone | Data unavailable |
| Global search over 100 profiles + 200 prompts | ≤ 50 ms per keystroke | Data unavailable |
| localStorage footprint (profiles, vault, library, stats) | ≤ 2 MB typical; warn before browser quota (~5 MB) | Data unavailable |

### Electron (desktop shell)

| Metric | Budget | Measured |
| --- | --- | --- |
| Cold start to interactive drawer | ≤ 2 s on a typical laptop | Data unavailable |
| Idle memory, shell only (no profile open) | ≤ 200 MB | Data unavailable |
| Memory per open profile view | report actual; cap alive views (LRU) | Data unavailable |
| Profile switch (already-open view) | ≤ 300 ms to visible | Data unavailable |
| Installer size | report actual per OS | Data unavailable — fill from the real 1.4.0 release assets (see [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) §3/§9) |

### Android

| Metric | Budget | Measured |
| --- | --- | --- |
| APK size | ≤ 10 MB | Data unavailable — fill from the real `MultiAISwitcher-android.apk` release asset (see [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) §3/§9) |
| Cold start to profile list | ≤ 1.5 s on a mid-range phone | Data unavailable |
| Profile switch (warm process slot) | ≤ 500 ms to WebView visible | Data unavailable |
| Widget update after profile change | ≤ 1 s, no ANR | Data unavailable |
| Battery: idle, widget placed | no measurable drain (no polling) | Data unavailable |

## How to measure

### Web

1. Chrome DevTools → **Lighthouse** (mobile preset, throttled 4G + 4× CPU):
   record FCP / LCP / CLS / INP-proxy (TBT). Run 3×, report the median.
2. **Performance panel**: record opening the drawer, switching profiles,
   generating a brief from a large paste, typing in global search. Look for
   long tasks (> 50 ms) and dropped frames during animation.
3. **Network panel**: reload with cache disabled — confirm zero external
   requests for the shell itself.
4. On a real mid-range Android phone (not only desktop emulation): same
   flows, plus `chrome://inspect` remote profiling if needed.
5. The in-app "Performance notes (profiling)" section, where present, is a
   scratchpad — numbers only count once copied into the table above with
   device + date.

### Electron

1. Time cold start with a stopwatch / `console.time` around window-ready,
   5 runs, median. Test with 0, 4 and 12 profiles saved.
2. Task Manager / Activity Monitor / `ps`: shell-only memory, then memory
   after opening each profile; confirm the alive-view cap actually evicts.
3. Switch timing: record with the Performance panel in the shell renderer.

### Android

1. `adb shell am start -W` for cold-start time; Android Studio Profiler for
   CPU/memory while switching profiles and updating the widget.
2. APK size from the release artifact itself (`ls -l`), not the estimate.
3. Test on a real device — an emulator number is not a device number, and
   WebView login behaviour differs anyway (see FAQ).

## Rules that keep it fast

- **No blank screen**: the shell renders profiles from local storage
  immediately; nothing waits on the network to show the drawer.
- **No heavy assets in the shell**: no webfonts, no CDN scripts, icons are
  small local PNGs; any future image must be compressed and sized for its
  display slot.
- **Cap the work**: vault briefs are length-capped, search is local and
  debounced, stats history is pruned (366 days), brief history keeps the
  last 20 versions.
- **Animations are transform/opacity only** and respect
  `prefers-reduced-motion` (see [ACCESSIBILITY.md](ACCESSIBILITY.md)).
- If a budget is missed, record the real number and the fix — never edit
  the budget quietly to match a slow result.

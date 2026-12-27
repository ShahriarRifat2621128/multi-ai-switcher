# Context Vault — templates & smarter transfer-brief spec

Status: **merged and shipping in 1.3.0.** The §7 integration is done: the
reference block lives in `index.html` and `electron/renderer/app.js` (web
passes the active template label), and Android `MainActivity.kt` ports the
same rules. This file remains the spec of record for the brief format and
extraction rules. CI/device verification is still pending — the Android
port is pinned by static source-contract checks, not an on-device run.

- Reference implementation + tests: [`tests/vault-brief.test.js`](../tests/vault-brief.test.js)
  — run `node --test "tests/*.test.js"` (135 tests, no dependencies),
  including shipped-copy parity (`tests/vault-brief-parity.test.js`) and
  redaction coverage (`tests/redaction.test.js`).
- The code between the `REFERENCE IMPLEMENTATION` markers in that file is the
  exact block to copy into the web/Electron builds. It is plain
  browser-compatible JS, deterministic, local-only, no network, no AI call.

## 1. Where we were before the merge

| Surface | Brief builder before merge | Templates |
| --- | --- | --- |
| Web `index.html` | `makeBrief(text, from)` — keyword substring pick | 4 (`bug`, `coding`, `study`, `writing`), header prefix from `activeTemplate` |
| Electron `electron/renderer/app.js` | same `makeBrief(text, from)` | none wired |
| Android `MainActivity.kt` | `makeBrief(text)` — same keyword pick | none |

Current weaknesses this spec fixes:

- Bare substrings misfire: `final` matches "final exam", `then ` matches
  "then we ate lunch", and one line can land in several sections at once.
- Only goal / decisions / files+links (combined) / next steps — no blockers,
  no open questions, files are never actually extracted (only URLs).
- No dedupe, no length cap (a huge paste makes a huge brief), unfilled
  template fields (`Error message / logs:` with nothing after it) pollute it.
- A pasted API key or password is copied verbatim into the next account.

## 2. Output format (new)

Section order is fixed. `FILES / LINKS:` splits into `FILES:` and `LINKS:`;
`BLOCKERS:` and `OPEN QUESTIONS:` are new. Saved briefs and vault JSON
(`{title, from, brief, at}`) are untouched — only newly made briefs change shape.

```
CONTINUE CODING — CONTEXT TRANSFER BRIEF (from Muse — Main)

GOAL / TOPIC:
Ship the offline flashcard app before Friday

KEY DECISIONS:
- We decided to use SQLite instead of Realm

FILES:
- src/app.js
- src/db/schema.ts

LINKS:
- https://example.com/docs/guide

NEXT STEPS:
- wire the import button

BLOCKERS:
- waiting for the design assets from Sara

OPEN QUESTIONS:
- Should we support Bengali decks in v1?

FULL CONTEXT:
<the pasted text, secrets redacted, possibly truncated — see §5>
```

Empty sections keep a placeholder (`- (add decisions)`, `- (none found)`,
`- (none noted)`) so the user sees what to fill in before copying.

## 3. Extraction rules

`extractBrief(text, opts)` returns
`{ goal, decisions[], files[], links[], nextSteps[], blockers[], questions[] }`.
`makeBrief(text, from, opts)` renders it. `opts` is new and optional
(`{ template, maxChars, maxItemChars, includeFullContext, limits }`), so
existing call sites keep working unchanged.

Line cleaning first: blockquote `>`, bullets, numbering, markdown headings and
bold, and speaker prefixes (`User:`, `Assistant:`, `Claude:`, …) are stripped —
in either order (`Assistant: 1. Next: …` works).

Then each line is classified **once**, in this precedence order:

1. **Explicit label** — `Goal:`, `Decision:`, `Next:`, `Blocked:`,
   `Open question:`, `Files changed so far:`, … (full map in
   `VAULT_LABEL_MAP`). Only known labels count, so `12:30` or `C:\path` are
   never mistaken for labels. An empty label line (unfilled template field)
   is dropped.
2. **Checkbox** — `- [ ]` → next steps, `- [x]` → decisions (done work).
3. **Undecided** — "not decided", "undecided", "haven't approved" → open
   questions, never decisions.
4. **"No blockers"** lines classify as nothing.
5. **Resolved** — "fixed", "resolved", "now works" → decisions (beats blocker
   words in the same line: "the login error is fixed" is not a blocker).
6. **Strong blocker** — `blocked`, `blocker`, `stuck`, `waiting on/for`
   (beats a trailing `?`: "Blocked on the API key, what now?" is a blocker).
7. **Question** — line ends with `?`, or says "open question".
8. **Weak blocker** — `cannot/can't`, `fails/failing`, `error`, `crashes`,
   `broken`, "doesn't work".
9. **Decision** — `decided`, `decision`, `agreed`, `approved`, `confirmed`,
   `chosen/chose/selected`, `will use`, `done/completed/finished`.
   Bare `final` no longer counts.
10. **Next step** — starts with `next/todo/action` or an imperative verb
    (`add, fix, build, test, write, send, check, update, create, implement,
    review, deploy, install, run, please`), or contains `next step`, `todo`,
    `pending`, `need to`, `must`, `should`, `will <verb>`. Bare `then` no
    longer counts.

**Goal:** explicit `Goal:`-style label wins; otherwise the first meaningful
line (≥12 chars, not a greeting, question, heading or classified line).
Template headings (`BUG FIX HANDOVER`, …) are ignored.

**Files** are harvested from the whole paste (in addition to line
classification): backtick paths, `dir/name.ext` paths, Windows paths
(`D:\Code\app\main.js`), and bare filenames with a known extension
(`README.md`, `MainActivity.kt`). URLs are removed before file scanning, and
version numbers (`1.2.3`) are not files.

**Links:** markdown links (URL kept, label dropped), bare `http(s)://…`, and
`www.…` (normalised to `https://www.…`). Trailing sentence punctuation and
unbalanced `)` are stripped.

**Order** inside each section is the order lines appeared in the paste.

## 4. Templates

The four existing web templates stay as they are; the new extractor understands
their field labels, so a filled-in template produces a clean brief instead of
echoing empty fields. Mapping of each template field:

| Template | Field | Lands in |
| --- | --- | --- |
| 🐛 Bug fix | `Problem:` | Goal |
| | `What actually happens:` / `Error message / logs:` | Blockers |
| | `What I already tried:` | Decisions |
| | `Code / files involved:` | Files |
| | `What I expected:` / `Steps to reproduce:` | Full context only |
| | closing `Please help me…` line | Next steps |
| 💻 Continue coding | `Project:` / `Goal of this session:` | Goal (first one wins) |
| | `Current state (what works):` / `Decisions already made (do not redo):` / `Constraints …:` | Decisions |
| | `Files changed so far:` | Files |
| | `Next task:` | Next steps |
| 📚 Study | `Subject / chapter:` | Goal |
| | `Topics I am stuck on:` | Blockers |
| | `Questions from last session:` | Open questions |
| | `Exam or deadline:` / `Topics I already understand:` / `How I learn best …:` | Full context only |
| ✍️ Writing | `Piece …:` / `Main point in one line:` | Goal (first one wins) |
| | `Audience and tone:` / `Draft or outline so far:` / `Points that must be included:` / `Length / format limits:` | Full context only |

Notes: when two goal fields are filled, the first becomes the goal and the
other remains in FULL CONTEXT. "Full context only" fields are deliberately not
keyword-classified (e.g. "Topics I already understand: recursion" must not
become a decision). More copy-paste templates built only from labels the
extractor already understands are in §8 below — no code change needed to use
them.

## 5. Dedupe, caps, redaction

- **Dedupe:** within a section, duplicates collapse after normalisation
  (case/punctuation/spacing; Unicode-aware — letters, marks and numbers in
  any script, so distinct pure-Bangla items never collapse into each other,
  while true Bangla duplicates still do), a line contained in a longer line
  collapses into it (longer wording wins), and ≥90% token overlap collapses. Genuinely
  different items that share wording both survive ("export … to CSV format"
  vs "… to PDF format" — covered by a test). The same line never appears in
  two prose sections.
- **Per-section limits:** decisions 8, files 12, links 12, next steps 8,
  blockers 6, questions 6. **Per-item cap:** 240 chars, ellipsis-truncated.
- **Total length cap:** `maxChars`, default **6000** (clamped ≥300). The brief
  never exceeds it: FULL CONTEXT is truncated first (with a
  `[Full context truncated to fit N characters — original was M characters.]`
  marker), then dropped entirely, then bullets are dropped from the longest
  sections, then the goal shrinks. Structured sections outlive raw paste.
- **Secret redaction** (`redactVaultSecrets`, applied to sections *and* full
  context): `password:`/`api_key =`/`secret:`-style assignments, `Bearer …`
  tokens, and known key shapes (`sk-…`, `ghp_…`/`github_pat_…`, `AKIA…`,
  `xoxb-…`, `AIza…`) become `[REDACTED]`. This is a safety net, not a
  guarantee — the UI copy should still tell users not to paste passwords.
- `includeFullContext: false` omits the raw paste entirely (useful for a
  short brief); default keeps today's behaviour.

## 6. Honest limits

Rule-based and English-keyword based: it extracts and tidies, it does not
summarise or understand. Bangla/Banglish pastes still get goal/files/links and
label-based extraction, but keyword sections will mostly stay empty — explicit
labels (`Goal:`, `Next:`, `Blocked:`) are the reliable path there; distinct
labelled Bangla items in one section are all kept (dedupe is Unicode-aware).
Sarcasm, multi-line wrapped sentences, and a decision buried mid-paragraph can be
missed or misfiled; the brief stays editable before copying, as today.

## 7. Integration spec for the parent merge (exact)

Do not change storage keys, saved-brief shape, export/import JSON, or any
profile/session code. Only the brief builders and two copy strings change.

### 7.1 Web — `index.html`

1. Replace the existing `function makeBrief(text, from) { … }` with the
   reference block from `tests/vault-brief.test.js` (between the
   `REFERENCE IMPLEMENTATION` markers; the `module.exports` guard may be
   dropped or kept — harmless either way). Keep `TEMPLATES` and
   `activeTemplate` as they are.
2. In the `$("vMake").onclick` handler, pass the template label:
   `makeBrief(t, $("vFrom").value.trim(), { template: activeTemplate ? TEMPLATES[activeTemplate].label : "" })`
   (today the header prefix is built inside `makeBrief` from the global;
   the new builder takes it as an option and produces the identical header).
3. Copy: `vBrief` placeholder → `Your brief will appear here: goal, decisions,
   files, links, next steps, blockers, open questions.` Vault intro note may
   add: `Obvious passwords/keys in your paste are redacted automatically —
   still, never paste a password.`

### 7.2 Electron — `electron/renderer/app.js`

1. Replace its `function makeBrief(text, from) { … }` with the same reference
   block. The existing `$('vMake')` handler call
   `makeBrief(text, $('vFrom').value.trim())` works unchanged.
2. Optional parity: wire the four template buttons like web and pass
   `{ template: label }`; not required for the smarter brief.
3. Same placeholder copy change in `electron/renderer/index.html`.

### 7.3 Android — `MainActivity.kt`

Port `extractBrief`/`makeBrief` rule-for-rule (same precedence, label map,
limits, caps, redaction regexes; Kotlin `Regex` with `IGNORE_CASE`). Keep the
existing `makeBrief(text: String): String` signature and dialog flow; only the
body changes. Watch two porting traps: JS `\b`/`matchAll` semantics are fine
in Kotlin regex, but the file-extension alternation and the Windows-path
pattern need their backslashes doubled in Kotlin string literals. There is no
Android unit-test harness in the repo today, so verify by pasting the §2
example input into the dialog and comparing sections.

### 7.4 Verify after merge

```bash
node --test "tests/*.test.js"         # 135 tests, must stay green
```

Then in each surface: paste a filled Bug-fix template, a chat excerpt with a
blocker + question + duplicate decision, and a >6000-char paste; confirm
sections, dedupe, redaction and the truncation marker. Confirm an old saved
brief still opens/copies and vault JSON export/import still round-trips.

## 8. Copy-paste template library

The web version has four built-in template buttons (bug fix, continue
coding, study, writing). The seven templates below work on **every**
platform today with no code change: copy one, fill it in, paste it into
Context Vault, and make the brief. They are built only from labels the
extractor already understands (§3–§4), so every filled field lands in
the right brief section.

How to use any template:

1. Copy the block, replace the bracketed hints with your details.
2. Delete lines you don't need — empty fields are ignored anyway.
3. Repeat a label for multiple items (`Next:` three times = three next
   steps). Bangla items need no numbering — dedupe keeps distinct items
   in any script (see §5–§6).
4. Never paste passwords, API keys, or login codes into a template.
5. Make the brief, read it, edit it, then paste it as the first message
   in the other profile. Starter prompts for that first message are in
   [PROMPT_LIBRARY.md](PROMPT_LIBRARY.md).

### 8.1 🐛 Coding bug

```text
Problem: [one line — what is broken, where]
What I expected: [correct behaviour]
What actually happens: [actual behaviour]
Error message / logs: [exact error text, trimmed]
Steps to reproduce: [1. … 2. … 3. …]
What I already tried: [attempt + result]
Code / files involved: [file paths, comma-separated]
Links: [docs, issue, or reference URLs]
Open question: [anything you are unsure about]
Next: Find the root cause first, then propose the smallest safe fix
```

### 8.2 📚 Study session

```text
Subject / chapter: [subject, chapter, topic]
Exam or deadline: [date or "none"]
Topics I already understand: [comma-separated]
Topics I am stuck on: [the exact point where you get lost]
Questions from last session: [unanswered questions]
How I learn best (examples, practice questions, step by step): [your style]
Next: Teach the stuck topic with one example, then test me
```

### 8.3 ✍️ Writing

```text
Piece (essay / email / story / post): [what you are writing]
Main point in one line: [the one thing the reader must take away]
Audience and tone: [who reads it, how it should sound]
Draft or outline so far: [paste draft or outline points]
Points that must be included: [non-negotiable points/facts]
Length / format limits: [words, paragraphs, deadline]
Open question: [anything undecided — angle, title, ending]
Next: [outline first / draft from outline / tighten my draft]
```

### 8.4 🔎 Research

```text
Goal: [the question you are trying to answer, and why]
Decision: [scope already settled — region, date range, sources to trust]
Links: [sources found so far, one URL per line or comma-separated]
Blocked: [contradictions between sources, paywalls, missing data]
Open question: [what is still unknown]
Next: Compare the sources, mark what is settled vs disputed, cite each claim
```

Extra context lines without a known label (e.g. `My budget: …`,
`Deadline: …`) stay in the brief's FULL CONTEXT. Keep them free of
trigger words like "error" or "decided" if you don't want them
keyword-classified into a section.

### 8.5 💼 Business

```text
Goal: [what the business/task must achieve, with a number if you have one]
Decision: [choices already made — price, supplier, audience; do not redo]
Files: [price list, cost sheet, product photos — file names]
Links: [shop page, competitor, reference URLs]
Blocked: [what is stopping progress — stock, payment, delivery, time]
Open question: [undecided — pricing, offer, where to sell]
Next: [the single most valuable next action]
```

### 8.6 🧪 Exam revision

```text
Subject / chapter: [exam, chapters in scope]
Exam or deadline: [date, and hours left to revise]
Topics I already understand: [safe topics — light revision only]
Topics I am stuck on: [weak topics, weakest first]
Questions from last session: [questions you got wrong before]
Next: 1. [weakest topic — worked examples]
Next: 2. [mock questions under time]
Next: 3. [final formula/definitions check]
Blocked: [missing notes, unclear syllabus, no past papers]
```

### 8.7 🤝 Project handoff

```text
Project: [name + one-line purpose]
Goal of this session: [what the next person/session must achieve]
Current state (what works): [what is done and verified]
Decisions already made (do not redo): [settled choices + why]
Files changed so far: [paths, comma-separated]
Links: [repo, docs, design, live site]
Blocked: [waiting on whom/what]
Open question: [undecided items the receiver must resolve]
Next task: [first concrete task, small enough to start today]
```

### 8.8 What a filled template becomes

Input (research template, filled):

```text
Goal: Decide whether a small solar setup can run my study room lights
Decision: Budget ceiling is fixed; battery brands already shortlisted
Links: https://example.com/solar-guide
Blocked: Two sources disagree on panel output in cloudy weather
Open question: Is a 100W panel enough for 4 hours of light?
Next: Compare the sources and show the maths
```

The brief's structured sections then read:

```text
GOAL / TOPIC:
Decide whether a small solar setup can run my study room lights

KEY DECISIONS:
- Budget ceiling is fixed; battery brands already shortlisted

LINKS:
- https://example.com/solar-guide

NEXT STEPS:
- Compare the sources and show the maths

BLOCKERS:
- Two sources disagree on panel output in cloudy weather

OPEN QUESTIONS:
- Is a 100W panel enough for 4 hours of light?
```

…followed by FILES (none found, unless you named files) and the FULL
CONTEXT with your original text. The same mapping holds for every
template above: `Goal:`-family labels → goal, `Decision:` → key
decisions, `Next:`/`Next task:` → next steps, `Blocked:`/stuck-on
labels → blockers, `Open question:` → open questions, `Files:`/`Links:`
→ files/links, and the study/writing context fields → full context only.

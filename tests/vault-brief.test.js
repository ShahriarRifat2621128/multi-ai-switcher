'use strict';
/*
 * Context Vault — smarter transfer-brief extraction (Wave D reference spec).
 *
 * Standalone:  node tests/vault-brief.test.js      (also works with `node --test`)
 * No dependencies, no network, deterministic, local-only.
 *
 * The block between REFERENCE IMPLEMENTATION markers is the exact code copied
 * into index.html and electron/renderer/app.js in the integration merge
 * (see docs/VAULT_TEMPLATES.md §7). It is plain browser-compatible JS; the
 * module.exports guard at the end of the block is harmless in a browser and
 * may be dropped on copy. Android ports the same rules to Kotlin (§7.3).
 */

// ================= REFERENCE IMPLEMENTATION — COPY FROM HERE =================

const VAULT_BRIEF_DEFAULTS = {
  maxChars: 6000,        // hard cap on the whole brief, FULL CONTEXT included
  maxItemChars: 240,     // per bullet / goal cap (ellipsis-truncated)
  includeFullContext: true,
  limits: { decisions: 8, files: 12, links: 12, nextSteps: 8, blockers: 6, questions: 6 },
};

/** Redact obvious secrets so a brief never carries them into another account. */
function redactVaultSecrets(text) {
  return String(text == null ? '' : text)
    .replace(/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)/g, '[REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})\b/g, '[REDACTED]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [REDACTED]')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s\/:@]+:)[^\s\/@]+(@)/gi, '$1[REDACTED]$2')
    .replace(/\b([\w-]*?(?:password|passwd|pwd|api[_ -]?key|access[_ -]?token|auth[_ -]?token|refresh[_ -]?token|id[_ -]?token|client[_ -]?secret|private[_ -]?key|secret|token|cookie|session[_ -]?(?:id|token|cookie))(?:[_-][\w-]+)*)\s*[:=]\s*\S+/gi, '$1: [REDACTED]');
}

const VAULT_LABEL_MAP = (() => {
  const map = {};
  const add = (section, labels) => labels.forEach((l) => { map[l] = section; });
  add('goal', ['goal', 'objective', 'topic', 'project', 'problem',
    'goal of this session', 'main point', 'main point in one line',
    'subject / chapter', 'piece', 'piece (essay / email / story / post)']);
  add('decisions', ['decision', 'decisions', 'decided', 'decisions already made',
    'decisions already made (do not redo)', 'constraint', 'constraints',
    'constraints (language, libraries, style)', 'what i already tried',
    'current state', 'current state (what works)', 'done', 'completed']);
  add('files', ['file', 'files', 'files changed', 'files changed so far',
    'code / files involved', 'files involved']);
  add('links', ['link', 'links', 'url', 'urls', 'reference', 'references']);
  add('nextSteps', ['next', 'next step', 'next steps', 'next task', 'todo',
    'to do', 'action', 'action item', 'action items', 'pending', 'plan']);
  add('blockers', ['blocker', 'blockers', 'blocked', 'blocked by', 'stuck on',
    'topics i am stuck on', 'issue', 'issues', 'error', 'error message / logs',
    'what actually happens']);
  add('questions', ['question', 'questions', 'open question', 'open questions',
    'questions from last session', 'unclear']);
  // Known template labels that feed FULL CONTEXT only — never keyword-classified.
  add('context', ['what i expected', 'steps to reproduce', 'exam or deadline',
    'topics i already understand', 'audience and tone', 'draft or outline so far',
    'points that must be included', 'length / format limits',
    'how i learn best', 'how i learn best (examples, practice questions, step by step)']);
  return map;
})();

const VAULT_HEADINGS = new Set([
  'bug fix handover', 'continue coding', 'study session', 'writing handover',
  'context transfer brief', 'full context',
]);

function vaultCleanLine(raw) {
  let s = raw.replace(/^\s*>\s?/, '');                         // blockquote
  for (let i = 0; i < 2; i++) {                                // "Assistant: 1. …" / "1. User: …"
    s = s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')              // bullet / numbering
         .replace(/^#{1,6}\s+/, '')                            // markdown heading
         .replace(/^(?:user|assistant|human|me|ai|chatgpt|claude|gemini|muse)\s*:\s*/i, '');
  }
  return s.replace(/\*\*([^*]+)\*\*/g, '$1').trim();           // bold markers
}

function vaultNorm(s) {
  // Unicode letters/marks/numbers, not just [a-z0-9]: pure-Bangla (and any
  // non-Latin) items must not all normalise to '' and collapse in dedupe.
  // \p{M} keeps Bangla vowel signs / virama / nukta with their letters;
  // NFC makes composed and decomposed spellings of a word dedupe together.
  return s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

function vaultTruncate(s, max) {
  return s.length <= max ? s : s.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

/** Push with dedupe: exact-normalized duplicates and contained near-dupes collapse. */
function vaultPush(list, item, maxItemChars) {
  const value = vaultTruncate(item.trim(), maxItemChars);
  if (!value) return;
  const norm = vaultNorm(value);
  const tokens = new Set(norm.split(' ').filter(Boolean));
  for (let i = 0; i < list.length; i++) {
    const existing = vaultNorm(list[i]);
    if (existing === norm) return;
    const existingTokens = new Set(existing.split(' ').filter(Boolean));
    const smaller = tokens.size <= existingTokens.size ? tokens : existingTokens;
    const larger = smaller === tokens ? existingTokens : tokens;
    const shared = [...smaller].filter((t) => larger.has(t)).length;
    const contained = Math.min(existing.length, norm.length) >= 20 &&
      (existing.includes(norm) || norm.includes(existing));
    const nearDupe = smaller.size >= 5 && shared / smaller.size >= 0.9;
    if (contained || nearDupe) {
      if (norm.length > existing.length) list[i] = value;     // keep the longer wording
      return;
    }
  }
  list.push(value);
}

function vaultExtractLinks(text) {
  const links = [];
  const seen = new Set();
  const add = (url) => {
    let u = url.replace(/[.,;:!?]+$/, '');
    while (u.endsWith(')') && (u.split(')').length - 1) > (u.split('(').length - 1)) u = u.slice(0, -1);
    if (/^www\./i.test(u)) u = 'https://' + u;
    if (u && !seen.has(u)) { seen.add(u); links.push(u); }
  };
  for (const m of text.matchAll(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)) add(m[1]); // markdown links
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/g)) add(m[0]);
  for (const m of text.matchAll(/\bwww\.[^\s<>"']+/g)) add(m[0]);
  return links;
}

function vaultExtractFiles(textWithoutLinks) {
  const files = [];
  const seen = new Set();
  const add = (p) => {
    const v = p.replace(/^[("'`]+|[)"'`,;:]+$/g, '').replace(/\.$/, '');
    if (v && !seen.has(v)) { seen.add(v); files.push(v); }
  };
  for (const m of textWithoutLinks.matchAll(/`([^`\n]+)`/g)) {
    if (/[./\\]/.test(m[1]) && !/\s/.test(m[1].trim())) add(m[1].trim());
  }
  const ext = 'js|ts|tsx|jsx|mjs|py|kt|kts|java|c|cpp|h|html|css|json|md|txt|pdf|png|jpe?g|webp|svg|gif|apk|zip|gradle|xml|ya?ml|toml|sh|bat|exe|dmg|appimage|mp4|mp3|wav';
  const re = new RegExp(
    '(?:[A-Za-z]:\\\\[^\\s"\']+|(?:\\.{1,2}\\/)?(?:[\\w.-]+\\/)+[\\w.-]+|[\\w][\\w.-]*\\.(?:' + ext + '))\\b', 'gi');
  for (const m of textWithoutLinks.matchAll(re)) {
    if (!/^\d+\.\d+$/.test(m[0])) add(m[0]);                    // not a version number
  }
  return files;
}

/**
 * extractBrief(text, opts) -> { goal, decisions[], files[], links[],
 *                               nextSteps[], blockers[], questions[] }
 * Pure and deterministic. One line lands in at most one prose section
 * (files/links are additionally harvested from every line).
 * Precedence: explicit "Label:" > checkbox > undecided→question >
 * resolved→decision > strong blocker > question > weak blocker >
 * decision > next step. Bare "final" / "then" never classify (old false
 * positives: "final exam", "then we ate").
 */
function extractBrief(text, opts) {
  const o = Object.assign({}, VAULT_BRIEF_DEFAULTS, opts || {});
  o.limits = Object.assign({}, VAULT_BRIEF_DEFAULTS.limits, (opts && opts.limits) || {});
  const clean = redactVaultSecrets(text);
  const out = { goal: '', decisions: [], files: [], links: [], nextSteps: [], blockers: [], questions: [] };

  out.links = vaultExtractLinks(clean).slice(0, o.limits.links);
  const noLinks = clean.replace(/https?:\/\/[^\s<>"']+/g, ' ').replace(/\bwww\.[^\s<>"']+/g, ' ');
  vaultExtractFiles(noLinks).forEach((f) => vaultPush(out.files, f, o.maxItemChars));
  out.files = out.files.slice(0, o.limits.files);

  const seenClassified = new Set();
  const goalCandidates = [];

  for (const rawLine of clean.split(/\n+/)) {
    const checkbox = rawLine.match(/^\s*[-*]\s*\[([ xX])\]\s*(.+)$/);
    const line = vaultCleanLine(checkbox ? checkbox[2] : rawLine);
    if (!line || VAULT_HEADINGS.has(vaultNorm(line))) continue;
    if (/^-{3,}$/.test(line)) continue;

    // Explicit "Label: value" (only labels we know; "12:30" etc. fall through).
    const labelMatch = line.match(/^([A-Za-z][A-Za-z /()_-]{1,48}?)\s*:\s*(.*)$/);
    const label = labelMatch ? labelMatch[1].trim().toLowerCase() : null;
    const section = label ? VAULT_LABEL_MAP[label] : undefined;
    if (section) {
      const value = labelMatch[2].trim();
      if (!value) continue;                                    // unfilled template field
      if (section === 'goal') { if (!out.goal) out.goal = vaultTruncate(value, o.maxItemChars); }
      else if (section === 'files' || section === 'links') {
        // Harvested above from the whole text; also keep bare names listed here.
        value.split(/[,;]/).map((v) => v.trim()).filter(Boolean)
          .forEach((v) => { if (!/^https?:/i.test(v)) vaultPush(out.files, v, o.maxItemChars); });
      } else if (section !== 'context') {
        vaultPush(out[section], value, o.maxItemChars);
      }
      continue;
    }
    if (label && !labelMatch[2].trim()) continue;              // any empty "Label:" line

    const norm = vaultNorm(line);
    if (seenClassified.has(norm)) continue;                    // cross-section dedupe

    let target = null;
    if (checkbox) target = checkbox[1].toLowerCase() === 'x' ? 'decisions' : 'nextSteps';
    else if (/\b(not|never|undecided|haven'?t|hasn'?t)\b[^.]{0,24}\b(decided|decision|approved|confirmed|chosen)\b/i.test(line) ||
             /\bundecided\b/i.test(line)) target = 'questions';
    else if (/^\s*(no|none|nothing)\b[^.]{0,16}\b(blockers?|blocked|issues?)\b/i.test(line)) target = null;
    else if (/\b(fixed|resolved|unblocked|no longer blocked|now works)\b/i.test(line)) target = 'decisions';
    else if (/\b(blocked|blocker|stuck|waiting (?:on|for))\b/i.test(line)) target = 'blockers';
    else if (/\?\s*$/.test(line) || /\bopen questions?\b/i.test(line)) target = 'questions';
    else if (/\b(cannot|can'?t|can not|fails?|failing|failure|error|crashes?|broken|doesn'?t work|not working)\b/i.test(line)) target = 'blockers';
    else if (/\b(decided|decision|agreed|approved|confirmed|chosen|chose|selected|will use|done|completed|finished)\b/i.test(line)) target = 'decisions';
    else if (/^(next|todo|to do|action)\b/i.test(line) ||
             /\b(next steps?|todo|to-do|pending|need to|needs to|must|should)\b/i.test(line) ||
             /\bwill (?:add|fix|build|test|write|send|check|update|create|implement|deploy|review)\b/i.test(line) ||
             /^(add|fix|build|test|write|send|check|update|create|implement|review|deploy|install|run|please)\b/i.test(line)) target = 'nextSteps';

    if (target) {
      seenClassified.add(norm);
      vaultPush(out[target], line, o.maxItemChars);
    } else if (line.length >= 12 && !/^(hi|hello|hey|thanks|thank you|ok|okay)\b/i.test(line)) {
      goalCandidates.push(line);
    }
  }

  if (!out.goal && goalCandidates.length) out.goal = vaultTruncate(goalCandidates[0], o.maxItemChars);
  for (const key of Object.keys(o.limits)) out[key] = out[key].slice(0, o.limits[key]);
  return out;
}

/**
 * makeBrief(text, from, opts) -> string
 * Same call shape as the current app code; opts is new and optional:
 * { template: 'Bug fix', maxChars, maxItemChars, includeFullContext, limits }.
 * Total length never exceeds maxChars (clamped to >= 300): FULL CONTEXT is
 * truncated first, then bullets are dropped from the longest sections.
 */
function makeBrief(text, from, opts) {
  const o = Object.assign({}, VAULT_BRIEF_DEFAULTS, opts || {});
  o.maxChars = Math.max(300, o.maxChars | 0 || VAULT_BRIEF_DEFAULTS.maxChars);
  const b = extractBrief(text, o);
  const clean = redactVaultSecrets(text).trim();
  const header = (o.template ? String(o.template).replace(/\s+/g, ' ').trim().slice(0, 40).toUpperCase() + ' — ' : '') +
    'CONTEXT TRANSFER BRIEF' +
    (from ? ' (from ' + String(from).replace(/\s+/g, ' ').trim().slice(0, 60) + ')' : '');

  const render = (data, context) => [
    header, '',
    'GOAL / TOPIC:', data.goal || '(write the goal)', '',
    'KEY DECISIONS:', ...(data.decisions.length ? data.decisions.map((d) => '- ' + d) : ['- (add decisions)']), '',
    'FILES:', ...(data.files.length ? data.files.map((f) => '- ' + f) : ['- (none found)']), '',
    'LINKS:', ...(data.links.length ? data.links.map((l) => '- ' + l) : ['- (none found)']), '',
    'NEXT STEPS:', ...(data.nextSteps.length ? data.nextSteps.map((n) => '- ' + n) : ['- (add next steps)']), '',
    'BLOCKERS:', ...(data.blockers.length ? data.blockers.map((n) => '- ' + n) : ['- (none noted)']), '',
    'OPEN QUESTIONS:', ...(data.questions.length ? data.questions.map((n) => '- ' + n) : ['- (none noted)']),
    ...(context === null ? [] : ['', 'FULL CONTEXT:', context]),
  ].join('\n');

  let brief = render(b, o.includeFullContext ? clean : null);
  if (brief.length <= o.maxChars) return brief;

  if (o.includeFullContext && clean) {                        // 1) trim context first
    const overhead = render(b, '').length;
    const marker = '\n[Full context truncated to fit ' + o.maxChars +
      ' characters — original was ' + clean.length + ' characters.]';
    const room = o.maxChars - overhead - marker.length;
    if (room > 0) return render(b, clean.slice(0, room).trimEnd() + marker);
    brief = render(b, null);                                  // 2) drop context entirely
    if (brief.length <= o.maxChars) return brief;
  }
  const data = JSON.parse(JSON.stringify(b));                 // 3) drop bullets, longest first
  const order = ['questions', 'blockers', 'nextSteps', 'decisions', 'links', 'files'];
  while (brief.length > o.maxChars) {
    const key = order.filter((k) => data[k].length)
      .sort((a, c) => data[c].length - data[a].length)[0];
    if (!key) break;
    data[key].pop();
    brief = render(data, null);
  }
  if (brief.length > o.maxChars) {                            // 4) last resort: shrink goal
    data.goal = vaultTruncate(data.goal, Math.max(40, data.goal.length - (brief.length - o.maxChars)));
    brief = render(data, null);
  }
  return brief.length <= o.maxChars ? brief : brief.slice(0, o.maxChars - 1) + '…';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { makeBrief, extractBrief, redactVaultSecrets, VAULT_BRIEF_DEFAULTS };
}
// ================= REFERENCE IMPLEMENTATION — COPY TO HERE =================

// ============================== TESTS ==============================
const test = require('node:test');
const assert = require('node:assert/strict');

const FAKE_PW = 'hunter2' + 'secretvalue';            // synthetic fixtures only,
const FAKE_KEY = 'sk-' + '1234567890abcdefghijklmnopqrstuv'; // never real secrets
const SAMPLE = [
  'Goal: Ship the offline flashcard app before Friday',
  'We decided to use SQLite instead of Realm',
  '- decided to use SQLite instead of Realm.',
  'Final exam is on Dec 26, then we ate lunch',
  'Files changed so far: src/app.js, src/db/schema.ts',
  'See https://example.com/docs/guide. and www.example.org/spec',
  'Docs: [guide](https://example.com/docs/guide)',
  'Next: wire the import button in `src/import.js`',
  '- [ ] Add export to CSV',
  '- [x] Login screen finished',
  'Blocked: waiting for the design assets from Sara',
  'The sync job fails with a timeout error',
  'Should we support Bengali decks in v1?',
  'We have not decided on the pricing model yet',
  'No blockers on the Android build',
  'password: ' + FAKE_PW,
  'api_key = ' + FAKE_KEY,
].join('\n');

test('extracts every section from a realistic paste', () => {
  const b = extractBrief(SAMPLE);
  assert.equal(b.goal, 'Ship the offline flashcard app before Friday');
  assert.deepEqual(b.decisions, [
    'We decided to use SQLite instead of Realm',
    'Login screen finished',
  ]);
  assert.ok(b.files.includes('src/app.js'));
  assert.ok(b.files.includes('src/db/schema.ts'));
  assert.ok(b.files.includes('src/import.js'));
  assert.deepEqual(b.links, ['https://example.com/docs/guide', 'https://www.example.org/spec']);
  assert.deepEqual(b.nextSteps, [
    'wire the import button in `src/import.js`',
    'Add export to CSV',
  ]);
  assert.deepEqual(b.blockers, [
    'waiting for the design assets from Sara',
    'The sync job fails with a timeout error',
  ]);
  assert.deepEqual(b.questions, [
    'Should we support Bengali decks in v1?',
    'We have not decided on the pricing model yet',
  ]);
});

test('old false positives are gone: bare "final" / "then" classify nothing', () => {
  const b = extractBrief('Final exam is on Dec 26\nThen we ate lunch together');
  assert.deepEqual(b.decisions, []);
  assert.deepEqual(b.nextSteps, []);
});

test('dedupe: normalized duplicates and contained near-dupes collapse, longer wins', () => {
  const b = extractBrief([
    'We decided to use SQLite for local storage',
    'we decided to use sqlite for local storage!',
    'We decided to use SQLite for local storage because it works offline',
  ].join('\n'));
  assert.equal(b.decisions.length, 1);
  assert.match(b.decisions[0], /because it works offline/);
  // …but genuinely different items that merely share wording both survive.
  const c = extractBrief('Next: add export of all decks to CSV format\nNext: add export of all decks to PDF format');
  assert.equal(c.nextSteps.length, 2);
});

test('secrets are redacted from sections and full context', () => {
  const brief = makeBrief(SAMPLE, 'Muse — Main');
  assert.ok(!brief.includes(FAKE_PW));
  assert.ok(!brief.includes(FAKE_KEY));
  assert.match(brief, /\[REDACTED\]/);
  assert.equal(redactVaultSecrets('Authorization: Bearer ' + 'abcdefghijklmnop'),
    'Authorization: Bearer [REDACTED]');
});

test('template paste: filled fields map, empty fields and headings are ignored', () => {
  const b = extractBrief([
    'BUG FIX HANDOVER',
    'Problem: App crashes on the profile screen',
    'What I expected: Profile loads',
    'What actually happens: Blank screen after login',
    'Error message / logs:',
    'Steps to reproduce: Open app, tap profile',
    'What I already tried: Clearing cache did not help',
    'Code / files involved: MainActivity.kt',
    'Please help me find the root cause first',
  ].join('\n'));
  assert.equal(b.goal, 'App crashes on the profile screen');
  assert.deepEqual(b.blockers, ['Blank screen after login']);
  assert.deepEqual(b.decisions, ['Clearing cache did not help']);
  assert.ok(b.files.includes('MainActivity.kt'));
  assert.deepEqual(b.nextSteps, ['Please help me find the root cause first']);
});

test('goal fallback: first meaningful line, greetings and questions skipped', () => {
  const b = extractBrief('Hi there!\nHow are you today?\nBuilding a tuition tracker for Class 7 students\nNext: add fee reminders');
  assert.equal(b.goal, 'Building a tuition tracker for Class 7 students');
});

test('speaker prefixes, bullets, numbering and bold are stripped', () => {
  const b = extractBrief('User: **Goal:** Learn recursion properly\nAssistant: 1. Next: solve two tree problems');
  assert.equal(b.goal, 'Learn recursion properly');
  assert.deepEqual(b.nextSteps, ['solve two tree problems']);
});

test('resolved beats blocker; strong blocker beats trailing question mark', () => {
  const b = extractBrief('The login error is fixed now\nBlocked on the API key, what should we do?');
  assert.deepEqual(b.decisions, ['The login error is fixed now']);
  assert.deepEqual(b.blockers, ['Blocked on the API key, what should we do?']);
  assert.deepEqual(b.questions, []);
});

test('files: windows paths and bare names found, versions and URLs are not files', () => {
  const b = extractBrief('Edited D:\\Code\\app\\main.js and README.md, version 1.2.3, see https://example.com/a/b.js');
  assert.ok(b.files.some((f) => f.includes('main.js')));
  assert.ok(b.files.includes('README.md'));
  assert.ok(!b.files.some((f) => f.includes('1.2.3') || f.includes('example.com')));
  assert.deepEqual(b.links, ['https://example.com/a/b.js']);
});

test('per-section limits and per-item cap apply', () => {
  const many = Array.from({ length: 20 }, (_, i) => 'Next: task number ' + i).join('\n');
  assert.equal(extractBrief(many).nextSteps.length, VAULT_BRIEF_DEFAULTS.limits.nextSteps);
  const long = extractBrief('Goal: ' + 'x'.repeat(500));
  assert.ok(long.goal.length <= VAULT_BRIEF_DEFAULTS.maxItemChars);
  assert.ok(long.goal.endsWith('…'));
});

test('brief format: header, template prefix, all sections in order', () => {
  const brief = makeBrief(SAMPLE, 'Muse — Main', { template: 'Continue coding' });
  assert.ok(brief.startsWith('CONTINUE CODING — CONTEXT TRANSFER BRIEF (from Muse — Main)'));
  const order = ['GOAL / TOPIC:', 'KEY DECISIONS:', 'FILES:', 'LINKS:',
    'NEXT STEPS:', 'BLOCKERS:', 'OPEN QUESTIONS:', 'FULL CONTEXT:'];
  const positions = order.map((h) => brief.indexOf(h));
  assert.ok(positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1])));
});

test('length cap: full context truncated first, structured sections survive', () => {
  const big = SAMPLE + '\n' + 'filler line about the project history. '.repeat(400);
  const brief = makeBrief(big, '', { maxChars: 2000 });
  assert.ok(brief.length <= 2000, 'brief length ' + brief.length);
  assert.match(brief, /Full context truncated to fit 2000 characters/);
  assert.match(brief, /Ship the offline flashcard app/);
  assert.match(brief, /OPEN QUESTIONS:/);
});

test('length cap: tiny cap still respected by dropping bullets', () => {
  const brief = makeBrief(SAMPLE, 'Some Very Long Profile Name Here', { maxChars: 600 });
  assert.ok(brief.length <= 600, 'brief length ' + brief.length);
  assert.match(brief, /CONTEXT TRANSFER BRIEF/);
  assert.match(brief, /GOAL \/ TOPIC:/);
});

test('empty / junk input yields a structured placeholder brief, never throws', () => {
  for (const input of ['', '   \n\n', null, undefined, 42]) {
    const brief = makeBrief(input, '');
    assert.match(brief, /CONTEXT TRANSFER BRIEF/);
    assert.match(brief, /\(write the goal\)/);
    assert.match(brief, /BLOCKERS:\n- \(none noted\)/);
  }
});

test('includeFullContext:false omits the raw paste', () => {
  const brief = makeBrief(SAMPLE, '', { includeFullContext: false });
  assert.ok(!brief.includes('FULL CONTEXT:'));
  assert.match(brief, /OPEN QUESTIONS:/);
});

test('deterministic: same input, same brief', () => {
  assert.equal(makeBrief(SAMPLE, 'A'), makeBrief(SAMPLE, 'A'));
});

// ================= EXPANDED EDGE-CASE TESTS =================
// Added in the docs/tests upgrade wave. These pin down behaviour that the
// user guide / FAQ describe, including known limits (labelled as such), so
// the docs cannot silently drift away from the reference implementation.
// All secret-looking strings below are synthetic fixtures built by
// concatenation — never real credentials.

test('redaction: every known key shape is redacted, ordinary prose is untouched', () => {
  const shapes = [
    'ghp_' + 'A'.repeat(24),
    'gho_' + 'A'.repeat(24),
    'github_pat_' + 'B'.repeat(24),
    'AKIA' + 'C'.repeat(16),
    'xoxb-' + '1234567890ab',
    'AIza' + 'D'.repeat(24),
    'sk-' + 'E'.repeat(24),
  ];
  for (const shape of shapes) {
    assert.equal(redactVaultSecrets('token ' + shape + ' end'), 'token [REDACTED] end', shape.slice(0, 6));
  }
  // Assignment styles: colon, equals, spaced, hyphen/underscore key names.
  assert.equal(redactVaultSecrets('password = ' + FAKE_PW), 'password: [REDACTED]');
  assert.equal(redactVaultSecrets('api-key: ' + FAKE_PW), 'api-key: [REDACTED]');
  assert.equal(redactVaultSecrets('access_token=' + FAKE_PW), 'access_token: [REDACTED]');
  assert.equal(redactVaultSecrets('auth token: ' + FAKE_PW), 'auth token: [REDACTED]');
  assert.equal(redactVaultSecrets('secret: ' + FAKE_PW), 'secret: [REDACTED]');
  // Talking *about* passwords is not a secret and must survive.
  assert.equal(redactVaultSecrets('We decided to use a password manager for the team'),
    'We decided to use a password manager for the team');
  // Idempotent, and null/empty safe.
  const once = redactVaultSecrets('password: ' + FAKE_PW);
  assert.equal(redactVaultSecrets(once), once);
  assert.equal(redactVaultSecrets(null), '');
  assert.equal(redactVaultSecrets(''), '');
});

test('redaction: secrets inside classified lines and URLs never reach the brief', () => {
  const brief = makeBrief([
    'Goal: Rotate the leaked key sk-' + 'F'.repeat(24) + ' today',
    'Decision: the staging password: ' + FAKE_PW + ' must change',
    'Docs at https://example.com/callback?api_key=' + FAKE_PW,
  ].join('\n'), '');
  assert.ok(!brief.includes(FAKE_PW));
  assert.ok(!brief.includes('F'.repeat(24)));
  assert.match(brief, /\[REDACTED\]/);
});

test('caps: maxChars is clamped to at least 300 and always respected', () => {
  for (const cap of [1, 100, 299, 300, 301]) {
    const brief = makeBrief(SAMPLE, 'Muse — Main', { maxChars: cap });
    assert.ok(brief.length <= 300, 'cap ' + cap + ' gave ' + brief.length);
    assert.match(brief, /CONTEXT TRANSFER BRIEF/);
  }
  // A falsy maxChars means "use the default", not "no room at all".
  assert.ok(makeBrief(SAMPLE, '', { maxChars: 0 }).length > 300);
  const hugeGoal = makeBrief('Goal: ' + 'x'.repeat(5000), '', { maxChars: 400 });
  assert.ok(hugeGoal.length <= 400);
});

test('caps: custom limits and maxItemChars are honoured, zero limits empty a section', () => {
  const text = [
    'Decision: use SQLite for storage',
    'Decision: ship Android first',
    'Next: wire the import button for CSV files',
    'Next: add export to PDF',
    'See https://example.com/a and https://example.com/b',
  ].join('\n');
  const b = extractBrief(text, { limits: { decisions: 1, nextSteps: 0, links: 1 }, maxItemChars: 20 });
  assert.equal(b.decisions.length, 1);
  assert.ok(b.decisions[0].length <= 20 && b.decisions[0].endsWith('…'));
  assert.deepEqual(b.nextSteps, []);
  assert.equal(b.links.length, 1);
});

test('caps: files and links each stop at their section limit', () => {
  const files = Array.from({ length: 20 }, (_, i) => 'src/module' + i + '.js').join(' ');
  const links = Array.from({ length: 20 }, (_, i) => 'https://example.com/page' + i).join(' ');
  const b = extractBrief(files + '\n' + links);
  assert.equal(b.files.length, VAULT_BRIEF_DEFAULTS.limits.files);
  assert.equal(b.links.length, VAULT_BRIEF_DEFAULTS.limits.links);
});

test('caps: over-long template and profile names are truncated in the header', () => {
  const header = makeBrief('Goal: Ship it soon please', 'P'.repeat(80), { template: 'T'.repeat(80) }).split('\n')[0];
  assert.ok(header.startsWith('T'.repeat(40) + ' — CONTEXT TRANSFER BRIEF (from ' + 'P'.repeat(60) + ')'));
  assert.ok(!header.includes('T'.repeat(41)));
});

test('dedupe: case/punctuation variants collapse in every prose section', () => {
  const b = extractBrief([
    'Blocked: Sync fails on Android!',
    'blocked: sync fails on android',
    'Should we support offline decks?',
    'should we support offline decks',
    'Next: Add the export button',
    'Next: add the export button.',
  ].join('\n'));
  assert.deepEqual(b.blockers, ['Sync fails on Android!']);
  assert.equal(b.questions.length, 1);
  assert.deepEqual(b.nextSteps, ['Add the export button']);
});

test('dedupe: near-duplicates (>=90% shared tokens) collapse, first wording kept at equal length', () => {
  const b = extractBrief([
    'Next: add export of all decks to CSV format today please',
    'Next: add export of all decks to CSV format today now',
  ].join('\n'));
  assert.equal(b.nextSteps.length, 1);
});

test('dedupe: files collapse across case, links across markdown/bare/www forms', () => {
  const b = extractBrief([
    'Edited src/App.js and src/app.js and `docs/USER_GUIDE.md`',
    'See [guide](https://example.com/guide), https://example.com/guide and www.example.com/guide',
  ].join('\n'));
  assert.deepEqual(b.files.filter((f) => /app\.js/i.test(f)), ['src/App.js']);
  assert.ok(b.files.includes('docs/USER_GUIDE.md'));
  assert.deepEqual(b.links, ['https://example.com/guide', 'https://www.example.com/guide']);
});

test('blockers/questions: undecided phrasings are questions, never decisions', () => {
  const b = extractBrief([
    'Goal: Plan the pricing page for launch',
    "We haven't approved the discount tiers yet",
    'The launch date is not confirmed',
    'Pricing is still undecided',
  ].join('\n'));
  assert.deepEqual(b.decisions, []);
  assert.equal(b.questions.length, 3);
});

test('blockers/questions: precedence — weak blocker and question beat decision words', () => {
  const b = extractBrief([
    'Goal: Test project for precedence checks',
    'We decided the error handling approach',          // error -> blocker wins
    'Should we keep the decided design?',              // ? -> question wins
    'Open question about pricing tiers',               // phrase, no "?"
    'The export cannot run on low-memory phones',
    "Sync doesn't work after the update",
  ].join('\n'));
  assert.ok(b.blockers.includes('We decided the error handling approach'));
  assert.ok(b.blockers.includes('The export cannot run on low-memory phones'));
  assert.ok(b.blockers.includes("Sync doesn't work after the update"));
  assert.deepEqual(b.questions, ['Should we keep the decided design?', 'Open question about pricing tiers']);
  assert.deepEqual(b.decisions, []);
});

test('blockers/questions: "no blockers/issues" lines classify as nothing', () => {
  const b = extractBrief([
    'Goal: Ship the desktop build this week',
    'No blockers on the Android build',
    'No issues on the desktop build',
    'Nothing blocked right now',
  ].join('\n'));
  assert.deepEqual(b.blockers, []);
  assert.deepEqual(b.decisions, []);
  assert.equal(b.goal, 'Ship the desktop build this week');
});

test('labels: explicit label beats every keyword rule; first goal wins', () => {
  const b = extractBrief([
    'Goal: First goal wins here',
    'Goal: Second goal stays in full context only',
    'Decision: Keep SQLite even if sync is hard?',
    'Next: Fix the error banner copy',
    'Blocked: Waiting on review, can we ship?',
    'Open question: Which icon set do we ship',
  ].join('\n'));
  assert.equal(b.goal, 'First goal wins here');
  assert.deepEqual(b.decisions, ['Keep SQLite even if sync is hard?']);
  assert.deepEqual(b.nextSteps, ['Fix the error banner copy']);
  assert.deepEqual(b.blockers, ['Waiting on review, can we ship?']);
  assert.deepEqual(b.questions, ['Which icon set do we ship']);
});

test('labels: context-only template fields are never keyword-classified', () => {
  const b = extractBrief([
    'Goal: Write the launch post for students',
    'Topics I already understand: recursion, and we decided sorting is done',
    'Audience and tone: students, we decided on a friendly tone',
    'What I expected: the error would be fixed by now',
    'Exam or deadline: final exam on Dec 26',
  ].join('\n'));
  assert.deepEqual(b.decisions, []);
  assert.deepEqual(b.blockers, []);
  assert.equal(b.goal, 'Write the launch post for students');
});

test('labels: unknown empty labels drop, times and drive letters are not labels', () => {
  const b = extractBrief([
    'Random heading:',
    'Class starts at 12:30 in room 204 today',
    'Next: revise chapter three tonight',
  ].join('\n'));
  assert.equal(b.goal, 'Class starts at 12:30 in room 204 today');
  assert.deepEqual(b.nextSteps, ['revise chapter three tonight']);
});

test('checkboxes: [x]/[X] are done decisions, [ ] are next steps', () => {
  const b = extractBrief('- [X] Release notes written\n- [x] Icon exported\n- [ ] Upload the build');
  assert.deepEqual(b.decisions, ['Release notes written', 'Icon exported']);
  assert.deepEqual(b.nextSteps, ['Upload the build']);
});

test('links: trailing punctuation and unbalanced parentheses are stripped, balanced kept', () => {
  const b = extractBrief('See (https://example.com/guide_(v2)) and https://example.com/plain, plus www.example.com/a.');
  assert.deepEqual(b.links, ['https://example.com/guide_(v2)', 'https://example.com/plain', 'https://www.example.com/a']);
});

test('bangla: explicit English labels carry Bangla values into every section', () => {
  const b = extractBrief([
    'Goal: পরীক্ষার প্রস্তুতি শেষ করা',
    'Decision: প্রতিদিন সকালে পড়ব বলে ঠিক করেছি',
    'Next: অধ্যায় তিন পড়তে হবে',
    'Blocked: নোট খুঁজে পাচ্ছি না',
    'Open question: কোন অধ্যায় আগে পড়ব?',
  ].join('\n'));
  assert.equal(b.goal, 'পরীক্ষার প্রস্তুতি শেষ করা');
  assert.deepEqual(b.decisions, ['প্রতিদিন সকালে পড়ব বলে ঠিক করেছি']);
  assert.deepEqual(b.nextSteps, ['অধ্যায় তিন পড়তে হবে']);
  assert.deepEqual(b.blockers, ['নোট খুঁজে পাচ্ছি না']);
  assert.deepEqual(b.questions, ['কোন অধ্যায় আগে পড়ব?']);
});

test('bangla: unlabelled Bangla first line becomes the goal; files/links still harvested', () => {
  const b = extractBrief([
    'আমি আগামী সপ্তাহে রসায়ন পরীক্ষার জন্য প্রস্তুতি নিচ্ছি',
    'নোট আছে docs/chemistry-notes.md ফাইলে, দেখো https://example.com/chem',
  ].join('\n'));
  assert.equal(b.goal, 'আমি আগামী সপ্তাহে রসায়ন পরীক্ষার জন্য প্রস্তুতি নিচ্ছি');
  assert.ok(b.files.includes('docs/chemistry-notes.md'));
  assert.deepEqual(b.links, ['https://example.com/chem']);
});

test('bangla: distinct pure-Bangla bullets in one section are all preserved', () => {
  // Regression: dedupe normalisation used to keep only [a-z0-9], so every
  // pure-Bangla item normalised to '' and collapsed into the first one.
  // vaultNorm is Unicode-aware now; numbering is no longer needed.
  const b = extractBrief([
    'Next: অধ্যায় তিন পড়তে হবে',
    'Next: অনুশীলনী শেষ করতে হবে',
    'Next: অধ্যায় ৩ পড়ব',
    'Next: অধ্যায় ৪ পড়ব',
    'Decision: প্রতিদিন সকালে পড়ব',
    'Decision: রাতে নোট গুছিয়ে রাখব',
    'Blocked: নোট খুঁজে পাচ্ছি না',
    'Blocked: ল্যাপটপে চার্জ নেই',
    '- [ ] রসায়নের সূত্র মুখস্থ করা',
    '- [ ] গণিতের অঙ্ক অনুশীলন করা',
  ].join('\n'));
  assert.deepEqual(b.nextSteps, [
    'অধ্যায় তিন পড়তে হবে',
    'অনুশীলনী শেষ করতে হবে',
    'অধ্যায় ৩ পড়ব',
    'অধ্যায় ৪ পড়ব',
    'রসায়নের সূত্র মুখস্থ করা',
    'গণিতের অঙ্ক অনুশীলন করা',
  ]);
  assert.deepEqual(b.decisions, ['প্রতিদিন সকালে পড়ব', 'রাতে নোট গুছিয়ে রাখব']);
  assert.deepEqual(b.blockers, ['নোট খুঁজে পাচ্ছি না', 'ল্যাপটপে চার্জ নেই']);
  // Numbered items still work exactly as before.
  const numbered = extractBrief('Next: 1. অধ্যায় তিন পড়তে হবে\nNext: 2. অনুশীলনী শেষ করতে হবে');
  assert.deepEqual(numbered.nextSteps, ['1. অধ্যায় তিন পড়তে হবে', '2. অনুশীলনী শেষ করতে হবে']);
  // Both bullets land in the NEXT STEPS section itself, not only FULL CONTEXT.
  const brief = makeBrief('Next: অধ্যায় তিন পড়তে হবে\nNext: অনুশীলনী শেষ করতে হবে', '');
  const sections = brief.split('FULL CONTEXT:')[0];
  assert.ok(sections.includes('- অধ্যায় তিন পড়তে হবে'));
  assert.ok(sections.includes('- অনুশীলনী শেষ করতে হবে'));
});

test('bangla: true Bangla duplicates still dedupe (punctuation/spacing/spelling form)', () => {
  const b = extractBrief([
    'Next: অধ্যায় তিন পড়তে হবে',
    'Next: অধ্যায় তিন পড়তে হবে',          // exact duplicate
    'Next: অধ্যায় তিন পড়তে হবে।',          // danda punctuation only
    'Next:  অধ্যায়   তিন  পড়তে   হবে!',    // spacing + punctuation only
    '- [ ] অনুশীলনী শেষ করতে হবে',
    '- [ ] অনুশীলনী শেষ করতে হবে।',        // duplicate via checkbox path
  ].join('\n'));
  assert.deepEqual(b.nextSteps, ['অধ্যায় তিন পড়তে হবে', 'অনুশীলনী শেষ করতে হবে']);
  // Composed (\u09df) vs decomposed (\u09af + nukta \u09bc) spellings of
  // the same word are one item after NFC normalisation.
  const composed = 'Next: সম\u09dfমতো পড়া শেষ করতে হবে';
  const decomposed = 'Next: সম\u09af\u09bcমতো পড়া শেষ করতে হবে';
  assert.deepEqual(extractBrief(composed + '\n' + decomposed).nextSteps.length, 1);
});

test('bangla: contained Bangla near-dupe collapses; similar-but-different items survive', () => {
  const contained = extractBrief([
    'Next: অনুশীলনী শেষ করতে হবে',
    'Next: আজ রাতে অনুশীলনী শেষ করতে হবে',
  ].join('\n'));
  assert.deepEqual(contained.nextSteps, ['আজ রাতে অনুশীলনী শেষ করতে হবে']);
  const distinct = extractBrief([
    'Next: রসায়ন অধ্যায় তিন পড়তে হবে',
    'Next: পদার্থ অধ্যায় তিন পড়তে হবে',
  ].join('\n'));
  assert.deepEqual(distinct.nextSteps, [
    'রসায়ন অধ্যায় তিন পড়তে হবে',
    'পদার্থ অধ্যায় তিন পড়তে হবে',
  ]);
});

test('bangla: Banglish keyword lines and secret redaction still work', () => {
  const b = extractBrief([
    'Goal: Kalke theke DSA practice shuru korbo',
    'Next: recursion er 5 ta problem solve korte hobe',
    'Blocked: laptop e VS Code error dicche',
    'password: ' + FAKE_PW,
  ].join('\n'));
  assert.equal(b.goal, 'Kalke theke DSA practice shuru korbo');
  assert.deepEqual(b.nextSteps, ['recursion er 5 ta problem solve korte hobe']);
  assert.deepEqual(b.blockers, ['laptop e VS Code error dicche']);
  assert.ok(!JSON.stringify(b).includes(FAKE_PW));
});

test('robustness: CRLF, tabs, emoji and very long single lines never throw', () => {
  const brief = makeBrief('Goal: Ship it 🚀\r\n\tNext:\tadd the final polish pass\r\n' + 'word '.repeat(2000), '');
  assert.match(brief, /GOAL \/ TOPIC:\nShip it 🚀/);
  assert.ok(brief.length <= VAULT_BRIEF_DEFAULTS.maxChars);
  assert.doesNotThrow(() => extractBrief('\u0000\u0001 binary-ish \uFFFD text'));
});

// ---------- expansion: caps, options, redaction breadth, determinism ----------

test('options: includeFullContext=false omits the raw paste entirely', () => {
  const brief = makeBrief('Goal: Ship it\nNext: wire the button\nsecret-ish raw line', 'Muse', {
    includeFullContext: false,
  });
  assert.ok(!brief.includes('FULL CONTEXT'));
  assert.ok(!brief.includes('secret-ish raw line'));
  assert.match(brief, /NEXT STEPS:\n- wire the button/);
});

test('options: custom section limits are honoured', () => {
  const text = Array.from({ length: 6 }, (_, i) => 'Next: task number ' + i + ' to finish').join('\n');
  assert.equal(extractBrief(text, { limits: { nextSteps: 2 } }).nextSteps.length, 2);
  assert.equal(extractBrief(text).nextSteps.length, 6);
});

test('caps: maxChars is clamped to at least 300 and always respected', () => {
  const text = 'Goal: ' + 'ship the thing '.repeat(80) + '\n' +
    Array.from({ length: 30 }, (_, i) => 'Next: a fairly long task description number ' + i).join('\n');
  for (const maxChars of [10, 300, 1000]) {
    const brief = makeBrief(text, 'Muse', { maxChars });
    assert.ok(brief.length <= Math.max(300, maxChars), 'maxChars=' + maxChars);
  }
});

test('caps: a single over-long item is ellipsis-truncated to maxItemChars', () => {
  const b = extractBrief('Next: ' + 'very '.repeat(100) + 'long task');
  assert.equal(b.nextSteps.length, 1);
  assert.ok(b.nextSteps[0].length <= VAULT_BRIEF_DEFAULTS.maxItemChars);
  assert.ok(b.nextSteps[0].endsWith('…'));
});

test('redaction: provider token shapes and labelled secrets are all masked', () => {
  const fakes = [
    'ghp_' + 'A'.repeat(30),
    'github_pat_' + 'B'.repeat(30),
    'AKIA' + 'C'.repeat(16),
    'xoxb-' + '1234567890abcd',
    'AIza' + 'D'.repeat(30),
    'Bearer ' + 'E'.repeat(24),
    'api_key=' + 'F'.repeat(20),
    'access_token: ' + 'G'.repeat(20),
  ];
  const out = redactVaultSecrets(fakes.join('\n'));
  for (const fake of fakes) {
    assert.ok(!out.includes(fake.replace(/^Bearer |^api_key=|^access_token: /, '')), fake.slice(0, 12));
  }
  assert.ok((out.match(/\[REDACTED\]/g) || []).length >= fakes.length);
});

test('redaction: ordinary prose mentioning passwords is left alone', () => {
  const prose = 'We decided the password reset flow needs a clearer email.';
  assert.equal(redactVaultSecrets(prose), prose);
});

test('files vs links: version numbers and decimals are not files', () => {
  const b = extractBrief('Goal: Upgrade to version 2.5.1, pi is 3.14, edit src/app.js');
  assert.deepEqual(b.files, ['src/app.js']);
  assert.deepEqual(b.links, []);
});

test('empty and whitespace-only input still produce a complete brief skeleton', () => {
  for (const input of ['', '   \n\n  ', null, undefined]) {
    const brief = makeBrief(input, '');
    assert.match(brief, /CONTEXT TRANSFER BRIEF/);
    assert.match(brief, /GOAL \/ TOPIC:\n\(write the goal\)/);
    assert.match(brief, /OPEN QUESTIONS:\n- \(none noted\)/);
  }
});

test('determinism: same input, same brief, byte for byte', () => {
  const text = 'Goal: Ship it\nNext: wire the button\nBlocked: waiting for assets';
  assert.equal(makeBrief(text, 'Muse'), makeBrief(text, 'Muse'));
  assert.deepEqual(extractBrief(text), extractBrief(text));
});

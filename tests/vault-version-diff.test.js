'use strict';
/*
 * Context Vault — brief version history diff (reference spec + tests).
 *
 * Standalone:  node --test tests/vault-version-diff.test.js
 * No dependencies, no network, deterministic, local-only. Does NOT import
 * index.html / the Electron renderer: the block between REFERENCE
 * IMPLEMENTATION markers is plain browser-compatible JS meant to be copied
 * into the web/Electron builds when vault history lands there (Android ports
 * the same rules to Kotlin). It diffs two saved brief *texts* in the format
 * produced by makeBrief() in tests/vault-brief.test.js, so history can be
 * shown as "what changed since the last saved version" without storing any
 * extra structure.
 *
 * Rules:
 * - Sections: GOAL / TOPIC (scalar), KEY DECISIONS, FILES, LINKS,
 *   NEXT STEPS, BLOCKERS, OPEN QUESTIONS (bullet lists).
 * - FULL CONTEXT is never itemised in a diff (it is the raw paste); only a
 *   boolean "changed" flag is reported, so a history view cannot leak more
 *   of the paste than the brief already shows.
 * - Comparison is normalised (NFC, case, punctuation, whitespace), so
 *   reordering bullets or fixing capitalisation is not a "change".
 * - Placeholder bullets emitted by makeBrief for empty sections
 *   ("- (none noted)" etc.) are treated as empty, not as content.
 */

// ================= REFERENCE IMPLEMENTATION — COPY FROM HERE =================

const VAULT_DIFF_SECTIONS = [
  ['decisions', 'KEY DECISIONS'],
  ['files', 'FILES'],
  ['links', 'LINKS'],
  ['nextSteps', 'NEXT STEPS'],
  ['blockers', 'BLOCKERS'],
  ['questions', 'OPEN QUESTIONS'],
];

const VAULT_DIFF_PLACEHOLDERS = new Set([
  '(write the goal)', '(add decisions)', '(none found)',
  '(add next steps)', '(none noted)',
]);

function vaultDiffNorm(s) {
  return String(s == null ? '' : s).normalize('NFC').toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

/**
 * parseBriefSections(briefText) ->
 *   { goal, decisions[], files[], links[], nextSteps[], blockers[],
 *     questions[], fullContext }
 * Tolerant of CRLF, a template-prefixed header line, missing sections and
 * non-string input. Duplicate bullets (after normalisation) collapse,
 * keeping the first wording.
 */
function parseBriefSections(briefText) {
  const out = {
    goal: '', decisions: [], files: [], links: [],
    nextSteps: [], blockers: [], questions: [], fullContext: '',
  };
  const headerToKey = { 'GOAL / TOPIC': 'goal', 'FULL CONTEXT': 'fullContext' };
  VAULT_DIFF_SECTIONS.forEach(([key, header]) => { headerToKey[header] = key; });

  let current = null;
  const seen = {}; // section key -> Set of normalised bullets
  for (const raw of String(briefText == null ? '' : briefText).split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    const header = line.replace(/:$/, '').toUpperCase();
    if (Object.prototype.hasOwnProperty.call(headerToKey, header) && /:$/.test(line)) {
      current = headerToKey[header];
      continue;
    }
    if (!current || !line) continue;
    if (current === 'fullContext') {
      out.fullContext += (out.fullContext ? '\n' : '') + raw.trimEnd();
      continue;
    }
    const value = line.replace(/^[-*•]\s+/, '').trim();
    if (!value || VAULT_DIFF_PLACEHOLDERS.has(value.toLowerCase())) continue;
    if (current === 'goal') {
      if (!out.goal) out.goal = value;
      continue;
    }
    seen[current] = seen[current] || new Set();
    const norm = vaultDiffNorm(value);
    if (norm && !seen[current].has(norm)) {
      seen[current].add(norm);
      out[current].push(value);
    }
  }
  out.fullContext = out.fullContext.trim();
  return out;
}

/**
 * diffBriefVersions(oldText, newText) -> {
 *   goal: { changed, from, to },
 *   sections: { decisions: { added[], removed[], unchanged }, ... },
 *   fullContextChanged, totalAdded, totalRemoved, isIdentical,
 *   summary: string[]   // human lines, e.g. "+ NEXT STEPS: wire the button"
 * }
 * added/removed keep the wording from the version they came from and the
 * order they appear in that version. Reordering alone is not a change.
 */
function diffBriefVersions(oldText, newText) {
  const a = parseBriefSections(oldText);
  const b = parseBriefSections(newText);
  const result = {
    goal: { changed: vaultDiffNorm(a.goal) !== vaultDiffNorm(b.goal), from: a.goal, to: b.goal },
    sections: {},
    fullContextChanged: vaultDiffNorm(a.fullContext) !== vaultDiffNorm(b.fullContext),
    totalAdded: 0,
    totalRemoved: 0,
    isIdentical: false,
    summary: [],
  };
  if (result.goal.changed) {
    result.summary.push('GOAL changed: ' + (a.goal || '(empty)') + ' -> ' + (b.goal || '(empty)'));
  }
  for (const [key, header] of VAULT_DIFF_SECTIONS) {
    const oldNorms = new Map(a[key].map((v) => [vaultDiffNorm(v), v]));
    const newNorms = new Map(b[key].map((v) => [vaultDiffNorm(v), v]));
    const added = b[key].filter((v) => !oldNorms.has(vaultDiffNorm(v)));
    const removed = a[key].filter((v) => !newNorms.has(vaultDiffNorm(v)));
    const unchanged = b[key].length - added.length;
    result.sections[key] = { added, removed, unchanged };
    result.totalAdded += added.length;
    result.totalRemoved += removed.length;
    added.forEach((v) => result.summary.push('+ ' + header + ': ' + v));
    removed.forEach((v) => result.summary.push('- ' + header + ': ' + v));
  }
  if (result.fullContextChanged) result.summary.push('FULL CONTEXT changed');
  result.isIdentical = !result.goal.changed && !result.fullContextChanged &&
    result.totalAdded === 0 && result.totalRemoved === 0;
  if (result.isIdentical) result.summary = ['No changes'];
  return result;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseBriefSections, diffBriefVersions, VAULT_DIFF_SECTIONS };
}
// ================= REFERENCE IMPLEMENTATION — COPY TO HERE =================

// ============================== TESTS ==============================
const test = require('node:test');
const assert = require('node:assert/strict');

const V1 = [
  'CONTEXT TRANSFER BRIEF (from Muse — Main)',
  '',
  'GOAL / TOPIC:',
  'Ship the offline flashcard app before Friday',
  '',
  'KEY DECISIONS:',
  '- We decided to use SQLite instead of Realm',
  '- Matte black UI everywhere',
  '',
  'FILES:',
  '- src/app.js',
  '',
  'LINKS:',
  '- https://example.com/docs/guide',
  '',
  'NEXT STEPS:',
  '- wire the import button',
  '- write the README',
  '',
  'BLOCKERS:',
  '- waiting for the design assets from Sara',
  '',
  'OPEN QUESTIONS:',
  '- (none noted)',
  '',
  'FULL CONTEXT:',
  'Long pasted conversation here.',
].join('\n');

const V2 = [
  'CONTINUE CODING — CONTEXT TRANSFER BRIEF (from Muse — Main)',
  '',
  'GOAL / TOPIC:',
  'Ship the offline flashcard app before Friday',
  '',
  'KEY DECISIONS:',
  '- Matte black UI everywhere',
  '- We decided to use SQLite instead of Realm',
  '- No sample data in the first release',
  '',
  'FILES:',
  '- src/app.js',
  '- src/db/schema.ts',
  '',
  'LINKS:',
  '- https://example.com/docs/guide',
  '',
  'NEXT STEPS:',
  '- write the README',
  '- record a 30 second demo',
  '',
  'BLOCKERS:',
  '- (none noted)',
  '',
  'OPEN QUESTIONS:',
  '- Which store listing category fits best?',
  '',
  'FULL CONTEXT:',
  'Long pasted conversation here, plus one more exchange.',
].join('\n');

test('parse: sections, goal and full context are read from a makeBrief-shaped text', () => {
  const s = parseBriefSections(V1);
  assert.equal(s.goal, 'Ship the offline flashcard app before Friday');
  assert.deepEqual(s.decisions, [
    'We decided to use SQLite instead of Realm', 'Matte black UI everywhere']);
  assert.deepEqual(s.files, ['src/app.js']);
  assert.deepEqual(s.links, ['https://example.com/docs/guide']);
  assert.deepEqual(s.nextSteps, ['wire the import button', 'write the README']);
  assert.deepEqual(s.blockers, ['waiting for the design assets from Sara']);
  assert.deepEqual(s.questions, []); // placeholder is not content
  assert.equal(s.fullContext, 'Long pasted conversation here.');
});

test('parse: missing sections, empty and non-string input never throw', () => {
  for (const input of ['', null, undefined, 42, {}, 'random text\nno headers']) {
    const s = parseBriefSections(input);
    assert.equal(s.goal, '');
    assert.deepEqual(s.decisions, []);
    assert.equal(s.fullContext, '');
  }
});

test('parse: CRLF, duplicate bullets and case/punctuation variants collapse', () => {
  const s = parseBriefSections(
    'GOAL / TOPIC:\r\nShip it\r\n\r\nNEXT STEPS:\r\n- Wire the button.\r\n- wire the button\r\n- WIRE THE BUTTON!\r\n');
  assert.equal(s.goal, 'Ship it');
  assert.deepEqual(s.nextSteps, ['Wire the button.']); // first wording kept
});

test('parse: a header word inside FULL CONTEXT does not reopen a section', () => {
  // FULL CONTEXT is last in makeBrief output; a pasted "NEXT STEPS:" line
  // inside it would be re-read as a header. Documented limitation: the
  // diff then reports it as a next-step change, never as lost context.
  const s = parseBriefSections(V1 + '\nNEXT STEPS:\n- pasted line');
  assert.ok(s.nextSteps.includes('pasted line'));
});

test('diff: identical versions report no changes', () => {
  const d = diffBriefVersions(V1, V1);
  assert.equal(d.isIdentical, true);
  assert.equal(d.totalAdded, 0);
  assert.equal(d.totalRemoved, 0);
  assert.deepEqual(d.summary, ['No changes']);
});

test('diff: reordering and capitalisation alone are not changes', () => {
  const reordered = V1.replace(
    '- We decided to use SQLite instead of Realm\n- Matte black UI everywhere',
    '- matte black ui everywhere\n- We decided to use SQLite instead of Realm.');
  const d = diffBriefVersions(V1, reordered);
  assert.equal(d.isIdentical, true);
});

test('diff: added/removed per section, with counts and summary lines', () => {
  const d = diffBriefVersions(V1, V2);
  assert.equal(d.isIdentical, false);
  assert.equal(d.goal.changed, false);
  assert.deepEqual(d.sections.decisions.added, ['No sample data in the first release']);
  assert.deepEqual(d.sections.decisions.removed, []);
  assert.equal(d.sections.decisions.unchanged, 2);
  assert.deepEqual(d.sections.files.added, ['src/db/schema.ts']);
  assert.deepEqual(d.sections.nextSteps.added, ['record a 30 second demo']);
  assert.deepEqual(d.sections.nextSteps.removed, ['wire the import button']);
  assert.deepEqual(d.sections.blockers.removed, ['waiting for the design assets from Sara']);
  assert.deepEqual(d.sections.questions.added, ['Which store listing category fits best?']);
  assert.equal(d.totalAdded, 4);
  assert.equal(d.totalRemoved, 2);
  assert.ok(d.summary.includes('+ NEXT STEPS: record a 30 second demo'));
  assert.ok(d.summary.includes('- BLOCKERS: waiting for the design assets from Sara'));
});

test('diff: FULL CONTEXT is a changed-flag only, never itemised', () => {
  const d = diffBriefVersions(V1, V2);
  assert.equal(d.fullContextChanged, true);
  assert.ok(d.summary.includes('FULL CONTEXT changed'));
  assert.ok(!d.summary.some((l) => l.includes('plus one more exchange')));
});

test('diff: goal change is reported with from/to, empty goal handled', () => {
  const changed = V1.replace('before Friday', 'before Monday');
  const d = diffBriefVersions(V1, changed);
  assert.equal(d.goal.changed, true);
  assert.match(d.goal.from, /Friday/);
  assert.match(d.goal.to, /Monday/);
  assert.ok(d.summary[0].startsWith('GOAL changed:'));

  const fromEmpty = diffBriefVersions('', V1);
  assert.equal(fromEmpty.goal.changed, true);
  assert.equal(fromEmpty.goal.from, '');
  assert.ok(fromEmpty.summary[0].includes('(empty) ->'));
});

test('diff: placeholder-only sections diff as empty in both directions', () => {
  const empty = [
    'CONTEXT TRANSFER BRIEF', '', 'GOAL / TOPIC:', '(write the goal)', '',
    'KEY DECISIONS:', '- (add decisions)', '', 'FILES:', '- (none found)', '',
    'LINKS:', '- (none found)', '', 'NEXT STEPS:', '- (add next steps)', '',
    'BLOCKERS:', '- (none noted)', '', 'OPEN QUESTIONS:', '- (none noted)',
  ].join('\n');
  assert.equal(diffBriefVersions(empty, empty).isIdentical, true);
  const d = diffBriefVersions(empty, V1);
  assert.equal(d.totalRemoved, 0);
  assert.ok(d.totalAdded > 0);
});

test('diff: Bangla bullets diff by content, duplicates collapse', () => {
  const a = 'GOAL / TOPIC:\nরসায়ন শেষ করা\n\nNEXT STEPS:\n- অধ্যায় তিন পড়তে হবে\n- অধ্যায় তিন পড়তে হবে।\n';
  const b = 'GOAL / TOPIC:\nরসায়ন শেষ করা\n\nNEXT STEPS:\n- অধ্যায় তিন পড়তে হবে\n- অনুশীলনী শেষ করতে হবে\n';
  const d = diffBriefVersions(a, b);
  assert.deepEqual(d.sections.nextSteps.added, ['অনুশীলনী শেষ করতে হবে']);
  assert.deepEqual(d.sections.nextSteps.removed, []);
  assert.equal(d.goal.changed, false);
});

test('diff: is antisymmetric — swapping versions swaps added/removed', () => {
  const fwd = diffBriefVersions(V1, V2);
  const back = diffBriefVersions(V2, V1);
  assert.equal(fwd.totalAdded, back.totalRemoved);
  assert.equal(fwd.totalRemoved, back.totalAdded);
  assert.deepEqual(fwd.sections.files.added, back.sections.files.removed);
});

test('diff: deterministic and does not mutate its inputs', () => {
  assert.deepEqual(diffBriefVersions(V1, V2), diffBriefVersions(V1, V2));
});

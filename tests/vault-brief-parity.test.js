'use strict';
/*
 * Context Vault brief — shipped-copy parity + wider behaviour coverage.
 *
 * tests/vault-brief.test.js holds the reference implementation and its
 * unit tests. This file proves the copies actually shipped in the web
 * build (index.html) and the Electron renderer are the same code and
 * behave the same on a shared corpus, that the Android Kotlin port at
 * least carries the same limits/labels/redaction shapes (static check —
 * there is no Android unit-test harness in this repo, so Kotlin runtime
 * behaviour is NOT proven here), and that the builder holds its caps
 * and redaction under seeded pseudo-random pastes.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo, vaultBlockSource, loadVault } = require('./vault-extract.js');

const reference = loadVault('tests/vault-brief.test.js');
const web = loadVault('index.html');
const electron = loadVault('electron/renderer/app.js');

const FAKE_PW = 'hunter2' + 'secretvalue'; // synthetic fixture, never a real secret

const CORPUS = [
  '',
  'Goal: Ship the offline flashcard app before Friday\nNext: wire the import button\nBlocked: waiting for design assets',
  'আমি আগামী সপ্তাহে রসায়ন পরীক্ষার জন্য প্রস্তুতি নিচ্ছি\nNext: অধ্যায় তিন পড়তে হবে\nNext: অনুশীলনী শেষ করতে হবে',
  '- [x] Login screen finished\n- [ ] Add export to CSV\nShould we support Bengali decks in v1?',
  'Problem: App crashes on the profile screen\nWhat actually happens: Blank screen\nCode / files involved: MainActivity.kt',
  'password: ' + FAKE_PW + '\nGoal: Rotate the leaked key today please',
  'See https://example.com/docs/guide. and www.example.org/spec, edit src/app.js',
  'We decided to use SQLite instead of Realm\nwe decided to use sqlite instead of realm!',
];

test('parity: web and Electron ship the reference brief block byte for byte', () => {
  const ref = vaultBlockSource('tests/vault-brief.test.js');
  assert.equal(vaultBlockSource('index.html'), ref);
  assert.equal(vaultBlockSource('electron/renderer/app.js'), ref);
});

test('parity: web, Electron and reference agree on the shared corpus', () => {
  for (const input of CORPUS) {
    const expectedBrief = reference.makeBrief(input, 'Muse — Main');
    assert.equal(web.makeBrief(input, 'Muse — Main'), expectedBrief);
    assert.equal(electron.makeBrief(input, 'Muse — Main'), expectedBrief);
    assert.deepEqual(web.extractBrief(input), reference.extractBrief(input));
    assert.deepEqual(electron.extractBrief(input), reference.extractBrief(input));
    assert.equal(web.redactVaultSecrets(input), reference.redactVaultSecrets(input));
  }
});

test('parity: Android port carries the same caps, limits and label families (static)', () => {
  const kt = readRepo('android/app/src/main/java/com/shahriarrifat/multiaiswitcher/MainActivity.kt');
  // Same total/per-item caps and per-section limits as the JS defaults.
  assert.match(kt, /val maxChars = 6000/);
  assert.match(kt, /val maxItemChars = 240/);
  for (const pair of ['"decisions" to 8', '"files" to 12', '"links" to 12',
    '"nextSteps" to 8', '"blockers" to 6', '"questions" to 6']) {
    assert.ok(kt.includes(pair), 'Android limit missing: ' + pair);
  }
  // Same label families (goal/decision/next/blocked/question/context).
  for (const label of ['"goal of this session"', '"decisions already made"',
    '"next steps"', '"blocked by"', '"open questions"', '"what i expected"']) {
    assert.ok(kt.includes(label), 'Android label missing: ' + label);
  }
  // Same redaction shapes (see tests/redaction.test.js for JS runtime cases).
  for (const shape of ['sk-[A-Za-z0-9_-]{16,}', 'gh[pousr]_[A-Za-z0-9]{20,}',
    'github_pat_[A-Za-z0-9_]{20,}', 'AKIA[0-9A-Z]{16}', 'xox[baprs]-[A-Za-z0-9-]{10,}',
    'AIza[0-9A-Za-z_-]{20,}']) {
    assert.ok(kt.includes(shape), 'Android redaction shape missing: ' + shape);
  }
});

test('templates: docs copy-paste templates (research/business/exam/handoff) extract cleanly', () => {
  const research = web.extractBrief([
    'Goal: Decide whether a small solar setup can run my study room lights',
    'Decision: Budget ceiling is fixed; battery brands already shortlisted',
    'Links: https://example.com/solar-guide',
    'Blocked: Two sources disagree on panel output in cloudy weather',
    'Open question: Is a 100W panel enough for 4 hours of light?',
    'Next: Compare the sources and show the maths',
  ].join('\n'));
  assert.equal(research.goal, 'Decide whether a small solar setup can run my study room lights');
  assert.deepEqual(research.decisions, ['Budget ceiling is fixed; battery brands already shortlisted']);
  assert.deepEqual(research.links, ['https://example.com/solar-guide']);
  assert.deepEqual(research.blockers, ['Two sources disagree on panel output in cloudy weather']);
  assert.deepEqual(research.questions, ['Is a 100W panel enough for 4 hours of light?']);
  assert.deepEqual(research.nextSteps, ['Compare the sources and show the maths']);

  const handoff = web.extractBrief([
    'Project: Tuition tracker for Class 7',
    'Goal of this session: Hand over the fee-reminder work',
    'Current state (what works): Profile list and fee table work',
    'Decisions already made (do not redo): SQLite, Android first',
    'Files changed so far: src/fees.js, src/db/schema.ts',
    'Blocked: Waiting on the payment provider reply',
    'Open question: SMS or WhatsApp reminders?',
    'Next task: Wire the reminder scheduler',
  ].join('\n'));
  // First goal-family field wins; the second stays in FULL CONTEXT only.
  assert.equal(handoff.goal, 'Tuition tracker for Class 7');
  assert.ok(handoff.decisions.includes('Profile list and fee table work'));
  assert.ok(handoff.decisions.includes('SQLite, Android first'));
  assert.ok(handoff.files.includes('src/fees.js'));
  assert.ok(handoff.files.includes('src/db/schema.ts'));
  assert.deepEqual(handoff.nextSteps, ['Wire the reminder scheduler']);

  const exam = web.extractBrief([
    'Subject / chapter: Chemistry, chapter 3',
    'Exam or deadline: Final exam on Dec 26',
    'Topics I already understand: Mole concept, and we decided it is done',
    'Topics I am stuck on: Equilibrium constants',
    'Questions from last session: Why does temperature shift equilibrium?',
    'Next: 1. Formula revision',
    'Next: 2. Mock questions under time',
  ].join('\n'));
  assert.equal(exam.goal, 'Chemistry, chapter 3');
  assert.deepEqual(exam.blockers, ['Equilibrium constants']);
  assert.deepEqual(exam.questions, ['Why does temperature shift equilibrium?']);
  assert.deepEqual(exam.nextSteps, ['1. Formula revision', '2. Mock questions under time']);
  // Context-only fields are never keyword-classified, even with trigger words.
  assert.deepEqual(exam.decisions, []);
});

test('goal fallback: greetings, questions, short and classified lines are skipped', () => {
  const b = web.extractBrief([
    'Hello!',
    'How is the project going today?',
    'Short',
    'Next: add the export button for decks',
    'Building a tuition tracker for Class 7 students in Dhaka',
  ].join('\n'));
  assert.equal(b.goal, 'Building a tuition tracker for Class 7 students in Dhaka');
  assert.deepEqual(b.nextSteps, ['add the export button for decks']);
});

test('one line, one prose section: a repeated line never lands twice', () => {
  const b = web.extractBrief([
    'Goal: Test project for cross-section dedupe',
    'The sync job fails with a timeout error',
    'The sync job fails with a timeout error',
  ].join('\n'));
  assert.deepEqual(b.blockers, ['The sync job fails with a timeout error']);
  assert.deepEqual(b.decisions, []);
  assert.deepEqual(b.nextSteps, []);
});

test('files/links are harvested even from context-only and classified lines', () => {
  const b = web.extractBrief([
    'Goal: Fix the import flow for decks',
    'What I expected: docs/import-spec.md to be followed, see https://example.com/spec',
    'Next: update src/import.js to match the spec',
  ].join('\n'));
  assert.ok(b.files.includes('docs/import-spec.md'));
  assert.ok(b.files.includes('src/import.js'));
  assert.deepEqual(b.links, ['https://example.com/spec']);
  assert.deepEqual(b.decisions, []); // context-only line not classified
});

test('header: template/from whitespace and newlines cannot break the first line', () => {
  const brief = web.makeBrief('Goal: Ship it soon please', 'Muse\nMain\tAccount', {
    template: 'Continue\ncoding',
  });
  const first = brief.split('\n')[0];
  assert.equal(first, 'CONTINUE CODING — CONTEXT TRANSFER BRIEF (from Muse Main Account)');
});

test('seeded fuzz: caps, section order and redaction hold for 200 random pastes', () => {
  // Deterministic PRNG (mulberry32) — same pastes on every run/machine.
  let seed = 0x5eed1234;
  const rand = () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const fragments = [
    'Goal: Ship the study app for students',
    'Decision: Use SQLite for local storage',
    'Next: wire the import button for CSV decks',
    'Blocked: waiting for the design assets',
    'Open question: Which icon set do we ship?',
    '- [x] Login screen finished',
    '- [ ] Add export to PDF format',
    'The sync job fails with a timeout error',
    'See https://example.com/guide and edit src/app.js',
    'Next: অধ্যায় তিন পড়তে হবে',
    'password: ' + FAKE_PW,
    'api_key = sk-' + 'A'.repeat(24),
    'Final exam is on Dec 26, then we ate lunch',
    'word '.repeat(120),
    '',
    '   ',
    '> quoted line about the project history',
  ];
  const order = ['GOAL / TOPIC:', 'KEY DECISIONS:', 'FILES:', 'LINKS:',
    'NEXT STEPS:', 'BLOCKERS:', 'OPEN QUESTIONS:'];
  const limits = web.VAULT_BRIEF_DEFAULTS.limits;
  for (let i = 0; i < 200; i++) {
    const lines = Array.from({ length: 1 + Math.floor(rand() * 30) },
      () => fragments[Math.floor(rand() * fragments.length)]);
    const input = lines.join('\n');
    const brief = web.makeBrief(input, 'Fuzz');
    assert.ok(brief.length <= web.VAULT_BRIEF_DEFAULTS.maxChars, 'cap, case ' + i);
    assert.ok(!brief.includes(FAKE_PW), 'password leaked, case ' + i);
    assert.ok(!brief.includes('A'.repeat(24)), 'api key leaked, case ' + i);
    const positions = order.map((h) => brief.indexOf(h));
    assert.ok(positions.every((p, j) => p >= 0 && (j === 0 || p > positions[j - 1])),
      'section order, case ' + i);
    const extracted = web.extractBrief(input);
    for (const key of Object.keys(limits)) {
      assert.ok(extracted[key].length <= limits[key], key + ' limit, case ' + i);
    }
    for (const key of ['decisions', 'nextSteps', 'blockers', 'questions']) {
      for (const item of extracted[key]) {
        assert.ok(item.length <= web.VAULT_BRIEF_DEFAULTS.maxItemChars,
          key + ' item cap, case ' + i);
      }
    }
    // Deterministic: same paste, same brief.
    assert.equal(web.makeBrief(input, 'Fuzz'), brief);
  }
});

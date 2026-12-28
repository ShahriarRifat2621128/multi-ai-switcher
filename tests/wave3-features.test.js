'use strict';
/*
 * Wave3: ranked multi-word search + recent searches, pinned/sortable vault
 * briefs, favorite/most-used prompt library, stats insights + CSV, and the
 * resumable getting-started checklist.
 *
 * The pure helpers are extracted from index.html between the WAVE3 markers
 * and run for real. Integration checks are static source contracts (no
 * browser here): they pin wiring and the security invariants (no new
 * password-type inputs, official-site-only opening unchanged, secret-like
 * text never remembered). They do NOT prove rendered behaviour.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');

const html = readRepo('index.html');
const start = html.indexOf('/* WAVE3-START');
const end = html.indexOf('/* WAVE3-END */');
assert.ok(start > 0 && end > start, 'WAVE3 pure block present');
const W = new Function(html.slice(start, end) +
  '\nreturn { searchNormalize, searchTokens, searchScore, searchMatches,' +
  ' searchSnippet, recentSearchesAdd, vaultSortItems, librarySortItems,' +
  ' sanitizeVarMemory, statsInsights, statsCsv, onboardingProgress,' +
  ' wordCount, CHECKLIST_STEPS };')();

// ------------------------------------------------------------------ search
test('searchNormalize: Latin accents fold, Bangla vowel signs survive', () => {
  assert.equal(W.searchNormalize('Café Résumé'), 'cafe resume');
  // ি / ে are combining marks: stripping all marks would mangle Bangla.
  assert.equal(W.searchNormalize('বাংলা'), 'বাংলা'.normalize('NFKD'));
  assert.ok(W.searchNormalize('কী').length >= 2);
  assert.equal(W.searchNormalize('a\u200bb'), 'ab');
  assert.equal(W.searchNormalize(null), '');
});

test('searchScore: every word must match; title > tags > body', () => {
  const item = { title: 'Study plan', tags: ['exam'], body: 'chemistry notes' };
  assert.ok(W.searchScore(item, 'study') > W.searchScore(item, 'exam'));
  assert.ok(W.searchScore(item, 'exam') > W.searchScore(item, 'chemistry'));
  assert.ok(W.searchScore(item, 'study chemistry') > 0, 'multi-word across fields');
  assert.equal(W.searchScore(item, 'study physics'), -1, 'AND semantics');
  assert.equal(W.searchScore(item, ''), -1);
  assert.equal(W.searchScore(null, 'x'), -1);
  // Prefix + exact title bonuses rank sensibly.
  const exact = W.searchScore({ title: 'exam', tags: [], body: '' }, 'exam');
  const prefix = W.searchScore({ title: 'exam prep', tags: [], body: '' }, 'exam');
  const substr = W.searchScore({ title: 'preexam', tags: [], body: '' }, 'exam');
  assert.ok(exact > prefix && prefix > substr);
  // Accent-insensitive.
  assert.ok(W.searchScore({ title: 'Café notes', tags: [], body: '' }, 'cafe') > 0);
});

test('searchMatches + searchSnippet', () => {
  assert.equal(W.searchMatches('Muse study account', 'Muse study'), true);
  assert.equal(W.searchMatches('Muse study account', 'Muse work'), false);
  assert.equal(W.searchMatches('anything', ''), true);
  const long = 'x'.repeat(200) + ' needle here ' + 'y'.repeat(200);
  const snip = W.searchSnippet(long, 'needle', 40);
  assert.ok(snip.includes('needle') && snip.length < 120);
  assert.ok(snip.startsWith('…') && snip.endsWith('…'));
  assert.equal(W.searchSnippet('short text', 'short'), 'short text');
  assert.ok(W.searchSnippet(long, 'absent', 30).endsWith('…'));
});

test('recentSearchesAdd: dedupe, cap 8, secret-like never remembered', () => {
  const isSecret = (t) => /password\s*=/.test(t);
  let list = [];
  list = W.recentSearchesAdd(list, '  Muse   study ', isSecret);
  assert.deepEqual(list, ['Muse study']);
  list = W.recentSearchesAdd(list, 'Muse study', isSecret);
  assert.deepEqual(list, ['Muse study'], 'case-insensitive dedupe, moved to front');
  list = W.recentSearchesAdd(list, 'password=hunter2secret', isSecret);
  assert.deepEqual(list, ['Muse study'], 'secret-like query not stored');
  list = W.recentSearchesAdd(list, 'x', isSecret);
  assert.deepEqual(list, ['Muse study'], 'too-short query not stored');
  for (let i = 0; i < 12; i++) list = W.recentSearchesAdd(list, 'query ' + i, isSecret);
  assert.equal(list.length, 8);
  assert.equal(list[0], 'query 11');
  assert.ok(W.recentSearchesAdd(['ok', 42, ''], '', isSecret).length <= 8);
});

// ------------------------------------------------------------------- vault
test('vaultSortItems: pinned first in every sort, input not mutated', () => {
  const items = [
    { title: 'Bravo', brief: 'short', at: 200 },
    { title: 'Alpha', brief: 'a much longer brief body', at: 100, pinned: true },
    { title: 'Charlie', brief: 'mid length', at: 300 },
  ];
  const before = items.map((i) => i.title);
  assert.deepEqual(W.vaultSortItems(items, 'newest').map((i) => i.title),
    ['Alpha', 'Charlie', 'Bravo']);
  assert.deepEqual(W.vaultSortItems(items, 'title').map((i) => i.title),
    ['Alpha', 'Bravo', 'Charlie']);
  assert.deepEqual(W.vaultSortItems(items, 'largest').map((i) => i.title),
    ['Alpha', 'Charlie', 'Bravo']);
  assert.deepEqual(W.vaultSortItems(items, 'bogus').map((i) => i.title),
    ['Alpha', 'Charlie', 'Bravo'], 'unknown mode falls back to newest');
  assert.deepEqual(items.map((i) => i.title), before, 'no mutation');
  assert.deepEqual(W.vaultSortItems(null, 'newest'), []);
});

// ----------------------------------------------------------------- library
test('librarySortItems: favorites first, then used/copied/newest/title', () => {
  const items = [
    { title: 'Old fav', at: 1, favorite: true, useCount: 0, lastUsed: null },
    { title: 'Popular', at: 2, useCount: 9, lastUsed: 500 },
    { title: 'Recent', at: 3, useCount: 1, lastUsed: 900 },
  ];
  assert.deepEqual(W.librarySortItems(items, 'used').map((i) => i.title),
    ['Old fav', 'Recent', 'Popular']);
  assert.deepEqual(W.librarySortItems(items, 'copied').map((i) => i.title),
    ['Old fav', 'Popular', 'Recent']);
  assert.deepEqual(W.librarySortItems(items, 'title').map((i) => i.title),
    ['Old fav', 'Popular', 'Recent']);
  assert.deepEqual(W.librarySortItems(undefined, 'used'), []);
});

test('sanitizeVarMemory: caps, drops secret-like keys/values and junk', () => {
  const isSecret = (t) => /sk-[A-Za-z0-9]{10,}/.test(t);
  const out = W.sanitizeVarMemory({
    topic: 'chemistry', name: 'Rifat',
    api: 'sk-abcdefghijklmnop', '': 'x', empty: '', num: 42,
    long: 'y'.repeat(500),
  }, isSecret);
  assert.equal(out.topic, 'chemistry');
  assert.equal(out.api, undefined, 'secret-like value dropped');
  assert.equal(out.empty, undefined);
  assert.equal(out.num, '42');
  assert.equal(out.long.length, 200);
  assert.deepEqual(W.sanitizeVarMemory(null, isSecret), {});
  assert.deepEqual(W.sanitizeVarMemory(['a'], isSecret), {});
  const many = {};
  for (let i = 0; i < 80; i++) many['k' + i] = 'v' + i;
  assert.ok(Object.keys(W.sanitizeVarMemory(many, isSecret)).length <= 40);
});

// ------------------------------------------------------------------- stats
test('statsInsights: last7 vs prev7, best day, averages, switch rate', () => {
  const keys14 = Array.from({ length: 14 }, (_, i) =>
    '2026-12-' + String(i + 1).padStart(2, '0'));
  const perDay = {};
  keys14.slice(0, 7).forEach((k) => { perDay[k] = { opens: 2, switches: 1 }; });
  keys14.slice(7).forEach((k) => { perDay[k] = { opens: 4, switches: 1 }; });
  perDay['2026-11-01'] = { opens: 10, switches: 5 };
  perDay['junk'] = { opens: 999, switches: 999 };
  perDay['2026-12-14'] = { opens: -3, switches: 'x' }; // corrupt day sanitised
  const ins = W.statsInsights(perDay, keys14);
  assert.equal(ins.prev7, 14);
  assert.equal(ins.last7, 24); // 6 days x4 + sanitised 0
  assert.ok(ins.deltaPct > 0);
  assert.deepEqual(ins.bestDay, { key: '2026-11-01', opens: 10 });
  assert.equal(ins.totalOpens, 14 + 24 + 10);
  assert.ok(ins.avgPerActiveDay > 0 && ins.switchRate >= 0 && ins.switchRate <= 100);
  const empty = W.statsInsights({}, keys14);
  assert.deepEqual([empty.last7, empty.totalOpens, empty.avgPerActiveDay], [0, 0, 0]);
  assert.equal(W.statsInsights(null, null).totalOpens, 0);
});

test('statsCsv: header, sorted valid dates only, counts sanitised', () => {
  const csv = W.statsCsv({
    '2026-12-02': { opens: 3, switches: 1 },
    '2026-12-01': { opens: 5, switches: 2 },
    'not-a-date': { opens: 99, switches: 99 },
    '2026-12-03': { opens: -1, switches: 1.9 },
  });
  assert.equal(csv, 'date,opens,switches\n2026-12-01,5,2\n2026-12-02,3,1\n2026-12-03,0,1\n');
  assert.equal(W.statsCsv(null), 'date,opens,switches\n');
});

// -------------------------------------------------------------- onboarding
test('onboardingProgress: done/total/pct/next/complete', () => {
  assert.deepEqual(W.onboardingProgress({}),
    { done: 0, total: 6, pct: 0, next: 'profile', complete: false });
  const half = W.onboardingProgress({ profile: true, open: true, vault: true });
  assert.equal(half.done, 3); assert.equal(half.pct, 50); assert.equal(half.next, 'prompt');
  const all = Object.fromEntries(W.CHECKLIST_STEPS.map((k) => [k, true]));
  assert.equal(W.onboardingProgress(all).complete, true);
  assert.equal(W.onboardingProgress(all).next, null);
  assert.equal(W.onboardingProgress({ profile: 'yes' }).done, 0, 'only true counts');
  assert.equal(W.onboardingProgress(null).done, 0);
});

test('wordCount', () => {
  assert.equal(W.wordCount('  one two\nthree '), 3);
  assert.equal(W.wordCount(''), 0);
  assert.equal(W.wordCount(null), 0);
});

// ------------------------------------------------------- integration (web)
test('integration: controls exist and are wired', () => {
  for (const id of ['checklist', 'checklistSteps', 'checklistDismiss', 'vSort',
    'libSort', 'libFavOnly', 'statLast7', 'statBestDay', 'statAvgDay',
    'statInsight', 'statCsv'])
    assert.ok(html.includes('id="' + id + '"'), id + ' present');
  assert.match(html, /\$\("vSort"\)\.onchange/);
  assert.match(html, /\$\("libSort"\)\.onchange/);
  assert.match(html, /\$\("libFavOnly"\)\.onclick/);
  assert.match(html, /\$\("statCsv"\)\.onclick/);
  assert.match(html, /data-pin/); assert.match(html, /data-dupe/);
  assert.match(html, /data-fav/);
  assert.match(html, /ArrowDown/); assert.match(html, /ArrowUp/);
  assert.match(html, /recentSearchRemember\(q\)/);
  assert.match(html, /Clear history/);
});

test('integration: new fields survive normalize + backup allowlists', () => {
  assert.match(html, /pinned:x\.pinned===true/, 'vault pin allowlisted');
  assert.match(html, /favorite:x\.favorite===true/);
  assert.match(html, /useCount:Math\.max\(0,Math\.min\(1000000/);
  // Editing a prompt keeps its favorite/count instead of resetting them.
  assert.match(html, /favorite:prev\?!!prev\.favorite:false/);
  // Vault delete is by id (safe under any sort), not by list position.
  assert.match(html, /vStore\(vLoad\(\)\.filter\(x=>x\.id!==it\.id\)\)/);
});

test('security: no new password fields, secrets never remembered, official sites only', () => {
  const pwInputs = [...html.matchAll(/<input[^>]*type="password"[^>]*>/g)].map((m) => m[0]);
  assert.equal(pwInputs.length, 3, 'only the three app-PIN inputs');
  for (const tag of pwInputs) assert.match(tag, /id="pin(?:New|Confirm|Entry)"/);
  // Recent searches + variable memory both pass the secret guard.
  assert.match(html, /recentSearchesAdd\(recentSearchesLoad\(\),q,looksSecret\)/);
  assert.match(html, /sanitizeVarMemory\(mem,looksSecret\)/);
  assert.match(html, /if\(answer&&!looksSecret\(answer\)\)mem\[v\]/);
  // Profile opening still derives the URL from SERVICES with noopener.
  const opens = [...html.matchAll(/window\.open\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(opens.length >= 1);
  for (const args of opens) {
    assert.match(args, /SERVICES\[p\.svc\]\.url/);
    assert.match(args, /noopener/);
  }
  // Checklist copy restates the official-login rule instead of asking for credentials.
  assert.match(html, /log in on the official site only/);
});

test('integration: checklist dismiss + reshow, flags hooked to real actions', () => {
  assert.match(html, /mas_checklist_dismissed/);
  assert.match(html, /removeItem\("mas_checklist_dismissed"\)/);
  for (const key of ['profile', 'prompt', 'search', 'backup'])
    assert.ok(html.includes('checklistFlag("' + key + '")'), key + ' flag hooked');
  assert.match(html, /role="progressbar"/);
});

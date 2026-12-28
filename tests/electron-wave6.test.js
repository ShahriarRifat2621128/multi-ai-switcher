'use strict';
/*
 * Wave6: Electron parity for the Wave3 web / Wave4 Android features —
 * ranked multi-word global search + recent searches, pinned/sortable/
 * duplicable vault briefs, prompt favorites + sorts + remembered
 * {{variable}} values, stats insights + counts-only CSV, and the
 * resumable getting-started checklist.
 *
 * Main-process helpers are required and run for real. Renderer wiring
 * checks are static source contracts (no Electron GUI here): they pin
 * ids, handlers and the security invariants (no password inputs,
 * secret-shaped text never remembered, device-local state never in a
 * backup). They do NOT prove rendered behaviour — desktop still needs
 * the smoke test in docs/RELEASE_CHECKLIST.md.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');
const main = require('../electron/main.js');

const SECRET_Q = 'password' + '=hunter2secretvalue';
const SECRET_V = 'sk-' + 'abcdefghijklmnop1234';

// ------------------------------------------------------------------ search
test('searchNormalize/score: accents fold, Bangla survives, AND + ranking', () => {
  assert.equal(main.searchNormalize('Café Résumé'), 'cafe resume');
  assert.equal(main.searchNormalize('বাংলা'), 'বাংলা'.normalize('NFKD'));
  assert.ok(main.searchNormalize('কী').length >= 2);
  const item = { title: 'Study plan', tags: ['exam'], body: 'chemistry notes' };
  assert.ok(main.searchScore(item, 'study') > main.searchScore(item, 'exam'));
  assert.ok(main.searchScore(item, 'exam') > main.searchScore(item, 'chemistry'));
  assert.ok(main.searchScore(item, 'study chemistry') > 0, 'multi-word across fields');
  assert.equal(main.searchScore(item, 'study physics'), -1, 'AND semantics');
  assert.equal(main.searchScore(item, ''), -1);
  assert.ok(main.searchScore({ title: 'Café notes', tags: [], body: '' }, 'cafe') > 0);
  assert.equal(main.searchMatches('Muse study account', 'Muse study'), true);
  assert.equal(main.searchMatches('Muse study account', 'Muse work'), false);
  const long = 'x'.repeat(200) + ' needle here ' + 'y'.repeat(200);
  const snip = main.searchSnippet(long, 'needle', 40);
  assert.ok(snip.includes('needle') && snip.startsWith('…') && snip.endsWith('…'));
});

test('globalSearch: ranked best-first across profiles, vault, prompts', () => {
  const data = {
    profiles: [
      { id: 'a', name: 'Muse — Study', service: 'Muse', group: 'Study', tags: ['exams'], note: 'chemistry' },
      { id: 'b', name: 'ChatGPT — Work', service: 'ChatGPT', group: 'Work', tags: [], note: 'study group' },
    ],
    vault: [
      { id: 'v1', title: 'Chemistry brief', from: 'Muse', brief: 'organic chemistry', pinned: true },
      { id: 'v2', title: 'Other', from: '', brief: 'mentions chemistry once' },
    ],
    prompts: [
      { id: 'p1', kind: 'prompt', title: 'Chemistry tutor', category: 'Study', tags: [], body: 'teach', favorite: true },
      { id: 'p2', kind: 'snippet', title: 'Concise', category: '', tags: [], body: 'chemistry' },
    ],
  };
  const chem = main.globalSearch(data, 'chemistry');
  assert.ok(chem.results.every((r) => typeof r.score === 'number'));
  const scores = chem.results.map((r) => r.score);
  assert.deepEqual(scores, [...scores].sort((x, y) => y - x), 'best first');
  assert.equal(chem.results[0].type, 'vault', 'title prefix beats body hit');
  assert.match(chem.results[0].title, /^★ /, 'pinned brief starred');
  assert.ok(chem.results.some((r) => r.title.startsWith('★ Chemistry tutor')));
  // Every word must match, across fields.
  assert.equal(main.globalSearch(data, 'Muse exams').results.length, 1);
  assert.equal(main.globalSearch(data, 'Muse nonexistent').results.length, 0);
  assert.deepEqual(main.globalSearch(data, '  ').results, []);
});

test('recentSearchesAdd: dedupe, cap 8, secret-shaped never stored/purged', () => {
  let list = main.recentSearchesAdd([], '  Muse   study ');
  assert.deepEqual(list, ['Muse study']);
  list = main.recentSearchesAdd(list, 'Muse study');
  assert.deepEqual(list, ['Muse study'], 'case-insensitive dedupe');
  assert.deepEqual(main.recentSearchesAdd(list, SECRET_Q), ['Muse study']);
  assert.deepEqual(main.recentSearchesAdd(list, 'x'), ['Muse study'], 'too short');
  // A secret-shaped entry already on disk is purged on load-clean.
  assert.deepEqual(main.recentSearchesAdd([SECRET_Q, 'ok query', 42], ''), ['ok query']);
  for (let i = 0; i < 12; i++) list = main.recentSearchesAdd(list, 'query ' + i);
  assert.equal(list.length, 8);
  assert.equal(list[0], 'query 11');
});

// ------------------------------------------------------------------- vault
test('vault: pinned survives clean/backup/markdown; sort pinned-first', () => {
  const items = main.cleanVaultItems([
    { title: 'Bravo', brief: 'short', at: 200 },
    { title: 'Alpha', brief: 'a much longer brief body', at: 100, pinned: true },
    { title: 'Charlie', brief: 'mid length', at: 300, pinned: 'yes' },
  ]);
  assert.equal(items[1].pinned, true);
  assert.equal(items[2].pinned, false, 'only true pins');
  const before = items.map((i) => i.title);
  for (const mode of ['newest', 'oldest', 'title', 'largest', 'bogus']) {
    assert.equal(main.vaultSortItems(items, mode)[0].title, 'Alpha', mode);
  }
  assert.deepEqual(main.vaultSortItems(items, 'title').map((i) => i.title),
    ['Alpha', 'Bravo', 'Charlie']);
  assert.deepEqual(items.map((i) => i.title), before, 'input not mutated');
  const backup = main.buildBackup([], items, {}, [], []);
  assert.equal(backup.vault.find((v) => v.title === 'Alpha').pinned, true);
  assert.match(main.vaultToMarkdown(items), /Pinned/);
  assert.equal(main.wordCount('  one two\nthree '), 3);
  assert.equal(main.wordCount(''), 0);
});

// ----------------------------------------------------------------- library
test('library: favorite survives clean/backup, never in a shareable pack', () => {
  const items = main.cleanPrompts([
    { id: 'p1', title: 'Fav', body: 'B', favorite: true, useCount: 99999999, lastUsedAt: 5 },
    { id: 'p2', title: 'Plain', body: 'C', favorite: 'yes' },
  ]);
  assert.equal(items[0].favorite, true);
  assert.equal(items[0].useCount, 1000000, 'useCount capped');
  assert.equal(items[1].favorite, false);
  const backup = main.buildBackup([], [], {}, items, []);
  assert.equal(backup.prompts[0].favorite, true, 'private backup keeps favorite');
  const pack = main.buildPromptPack(items);
  assert.ok(!JSON.stringify(pack).includes('favorite'), 'pack stays shareable-clean');
  assert.ok(!JSON.stringify(pack).includes('useCount'));
  const parsed = main.parsePromptPack(pack);
  assert.equal(parsed.items[0].favorite, false, 'pack import starts unfavorited');
});

test('librarySortItems: favorites, then pins, then used/copied/newest/title', () => {
  const items = [
    { title: 'Old fav', createdAt: 1, favorite: true, useCount: 0, lastUsedAt: 0 },
    { title: 'Pinned', createdAt: 2, pinned: true, useCount: 1, lastUsedAt: 100 },
    { title: 'Popular', createdAt: 3, useCount: 9, lastUsedAt: 500 },
    { title: 'Recent', createdAt: 4, useCount: 1, lastUsedAt: 900 },
  ];
  assert.deepEqual(main.librarySortItems(items, 'used').map((i) => i.title),
    ['Old fav', 'Pinned', 'Recent', 'Popular']);
  assert.deepEqual(main.librarySortItems(items, 'copied').map((i) => i.title),
    ['Old fav', 'Pinned', 'Popular', 'Recent']);
  assert.deepEqual(main.librarySortItems(items, 'title').map((i) => i.title),
    ['Old fav', 'Pinned', 'Popular', 'Recent']);
  assert.deepEqual(main.librarySortItems(null, 'used'), []);
});

test('sanitizeVarMemory: caps, drops secret-shaped keys/values and junk', () => {
  const out = main.sanitizeVarMemory({
    topic: 'chemistry', api: SECRET_V, [SECRET_Q]: 'x',
    '': 'x', empty: '', num: 42, long: 'y'.repeat(500),
  });
  assert.equal(out.topic, 'chemistry');
  assert.equal(out.api, undefined, 'secret-shaped value dropped');
  assert.equal(Object.keys(out).some((k) => k.includes('password')), false);
  assert.equal(out.empty, undefined);
  assert.equal(out.num, '42');
  assert.equal(out.long.length, 200);
  assert.deepEqual(main.sanitizeVarMemory(null), {});
  assert.deepEqual(main.sanitizeVarMemory(['a']), {});
  const many = {};
  for (let i = 0; i < 80; i++) many['k' + i] = 'v' + i;
  assert.ok(Object.keys(main.sanitizeVarMemory(many)).length <= 40);
});

// ------------------------------------------------------------------- stats
test('stats: switches counted, insights + counts-only CSV, summary fields', () => {
  const now = new Date(2026, 11, 28, 12).getTime();
  const day = 24 * 60 * 60 * 1000;
  let stats = main.cleanStats({});
  stats = main.recordOpen(stats, { id: 'a', service: 'Muse' }, now, false);
  stats = main.recordOpen(stats, { id: 'b', service: 'ChatGPT' }, now, true);
  stats = main.recordOpen(stats, { id: 'a', service: 'Muse' }, now - 10 * day, false);
  assert.equal(stats.totalOpens, 3);
  assert.equal(stats.totalSwitches, 1);
  assert.equal(stats.dailySwitches['2026-12-28'], 1);
  const perDay = main.perDayStats(stats);
  assert.deepEqual(perDay['2026-12-28'], { opens: 2, switches: 1 });
  const csv = main.statsCsv(perDay);
  assert.equal(csv, 'date,opens,switches\n2026-12-18,1,0\n2026-12-28,2,1\n');
  assert.ok(!/Muse|ChatGPT|profile/i.test(csv), 'CSV is counts only');
  assert.equal(main.statsCsv({ junk: { opens: 9, switches: 9 } }),
    'date,opens,switches\n');
  const summary = main.statsSummary(
    { profiles: [], vault: [], prompts: [], stats }, now);
  assert.equal(summary.opensLast7Days, 2);
  assert.equal(summary.opensPrev7Days, 1);
  assert.equal(summary.opensDeltaPct, 100);
  assert.deepEqual(summary.bestDay, { key: '2026-12-28', opens: 2 });
  assert.equal(summary.avgOpensPerActiveDay, 1.5);
  assert.equal(summary.switchRate, 33);
  assert.equal(summary.totalSwitches, 1);
  const empty = main.statsInsights({}, []);
  assert.deepEqual([empty.last7, empty.totalOpens, empty.switchRate], [0, 0, 0]);
});

// -------------------------------------------------------------- checklist
test('checklist: progress, auto-detect, flags cleaned and merged', () => {
  assert.deepEqual(main.onboardingProgress({}),
    { done: 0, total: 6, pct: 0, next: 'profile', complete: false });
  const half = main.onboardingProgress({ profile: true, open: true, vault: true });
  assert.equal(half.pct, 50);
  assert.equal(half.next, 'prompt');
  assert.equal(main.onboardingProgress({ profile: 'yes' }).done, 0, 'only true');
  const derived = main.deriveChecklistFlags({
    flags: { backup: true },
    profiles: [{ lastOpenedAt: 1 }],
    vault: [{ brief: 'x' }],
    prompts: [{ useCount: 2 }],
    stats: { totalOpens: 1, searches: 3 },
  });
  assert.deepEqual(derived, {
    profile: true, open: true, vault: true,
    prompt: true, search: true, backup: true,
  });
  assert.equal(main.onboardingProgress(derived).complete, true);
  const flagged = main.withChecklistFlag({ checklistFlags: { profile: true } }, 'search');
  assert.equal(flagged.checklistFlags.profile, true, 'existing flags kept');
  assert.equal(flagged.checklistFlags.search, true);
  assert.deepEqual(main.cleanChecklistFlags({ evil: true, profile: true }),
    { profile: true, open: false, vault: false, prompt: false, search: false, backup: false });
});

// ------------------------------------------------- settings / backup safety
test('settings: wave6 fields cleaned, secrets purged, backup stays clean', () => {
  const s = main.cleanSettings({
    recentSearches: ['Muse study', SECRET_Q],
    promptVarMemory: { topic: 'chem', api: SECRET_V },
    checklistFlags: { profile: true, evil: true },
    checklistDismissed: true,
    vaultSort: 'largest', librarySort: 'bogus', libraryFavOnly: true,
  });
  assert.deepEqual(s.recentSearches, ['Muse study']);
  assert.deepEqual(s.promptVarMemory, { topic: 'chem' });
  assert.equal(s.checklistFlags.evil, undefined);
  assert.equal(s.vaultSort, 'largest');
  assert.equal(s.librarySort, 'used', 'unknown sort falls back');
  assert.equal(s.libraryFavOnly, true);
  const backup = main.buildBackup([], [], s, [], []);
  const text = JSON.stringify(backup);
  for (const key of main.DEVICE_LOCAL_SETTINGS) {
    assert.equal(key in backup.settings, false, key + ' stays on device');
  }
  assert.ok(!text.includes('Muse study') && !text.includes('chem'),
    'recent searches + variable values never exported');
  const imported = main.sanitizeBackup({
    kind: 'multi-ai-switcher-backup', version: 1, profiles: [], vault: [],
    settings: { recentSearches: ['x y'], promptVarMemory: { a: 'b' } },
  });
  assert.equal('recentSearches' in imported.settings, false);
  assert.equal('promptVarMemory' in imported.settings, false);
});

// ------------------------------------------------------- renderer (static)
test('renderer (static): wave6 controls exist and are wired', () => {
  const app = readRepo('electron/renderer/app.js');
  for (const id of ['checklistSection', 'checklistSteps', 'checklistDismiss',
    'checklistBar', 'vSearch', 'vSort', 'libSort', 'libFavOnly',
    'promptFavorite', 'recentSearches', 'statCsv'])
    assert.ok(app.includes("'" + id + "'") || app.includes('"' + id + '"'),
      id + ' present');
  assert.match(app, /role', 'progressbar'|"progressbar"/);
  assert.match(app, /log in on the official site only/);
  assert.match(app, /api\.rememberSearch\(query\)/);
  assert.match(app, /api\.clearRecentSearches\(\)/);
  assert.match(app, /Clear history|clearHistory/);
  assert.match(app, /api\.getChecklist\(\)/);
  assert.match(app, /api\.statsCsv\(\)/);
  assert.match(app, /checklistDismissed: true/);
  assert.match(app, /checklistDismissed: false/, 'tour replay reshows checklist');
  assert.match(app, /vaultSortItems\(vaultItems\.filter/);
  assert.match(app, /librarySortItems\(promptItems/);
  assert.match(app, /wordCount\(item\.brief\)/);
  assert.match(app, /promptVarMemory/);
  assert.match(app, /secret-looking values are never stored/);
  // Vault delete is by id (safe under any sort/filter), not list position.
  assert.match(app, /vaultItems = vaultItems\.filter\(\(x\) => x\.id !== item\.id\)/);
  // Remembering happens on activation, not on every keystroke.
  const activate = app.slice(app.indexOf('async function activateGlobalSearchResult'));
  assert.ok(activate.indexOf('rememberSearch') < 600);
  assert.ok(!/addEventListener\('input'[\s\S]{0,200}rememberSearch/.test(app));
});

test('security (static): no password inputs, IPC guarded, preload minimal', () => {
  const html = readRepo('electron/renderer/index.html');
  const app = readRepo('electron/renderer/app.js');
  const preload = readRepo('electron/preload.js');
  const mainSrc = readRepo('electron/main.js');
  assert.ok(!/type="password"/.test(html), 'no password field in shell HTML');
  assert.ok(!/\.type = 'password'/.test(app), 'no password field built in JS');
  for (const channel of ['mas:remember-search', 'mas:clear-recent-searches',
    'mas:get-checklist', 'mas:stats-csv']) {
    const at = mainSrc.indexOf("ipcMain.handle('" + channel + "'");
    assert.ok(at > 0, channel + ' handler present');
    assert.match(mainSrc.slice(at, at + 200), /assertShellSender\(event\)/,
      channel + ' sender-checked');
    assert.ok(preload.includes(channel), channel + ' bridged');
  }
  // The bridge still accepts no URL and no password.
  assert.ok(!/openExternal|loadURL/.test(preload));
  // Import keeps this device's wave6 state instead of adopting a backup's.
  assert.match(mainSrc, /DEVICE_LOCAL_SETTINGS\.map\(\(k\) => \[k, current\[k\]\]\)/);
  // Switch counting: only a different already-active profile counts.
  assert.match(mainSrc, /activeProfileId && activeProfileId !== profile\.id/);
});

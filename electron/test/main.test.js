'use strict';

/* Pure-helper tests for main.js — run under plain Node (no Electron):
 *   npm test   (node --test test/)
 * main.js guards its Electron require, so importing it here is safe. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  isAllowedUrl,
  cleanGroup,
  cleanTags,
  normalizeProfile,
  cleanSettings,
  cleanCustomAccent,
  buildBackup,
  sanitizeBackup,
  cleanVaultItems,
  VAULT_MAX_VERSIONS,
  vaultToMarkdown,
  cleanPrompts,
  promptsToMarkdown,
  buildPromptPack,
  parsePromptPack,
  mergePromptPack,
  profileHealth,
  globalSearch,
  cleanStats,
  recordOpen,
  statsSummary,
  cleanNote,
  usageStreaks,
  cleanCombo,
  isReservedCombo,
  cleanMacros,
  macroForInput,
  autoLaunchSupport,
  pickEvictionVictim,
  MAX_LIVE_VIEWS,
  compareVersions,
  sanitizeReleaseUrl,
  evaluateRelease,
  writeJsonAtomic,
  readJsonFile,
  shortcutForInput,
  buildAppMenuTemplate,
  buildTrayMenuTemplate,
  UPDATE_RELEASES_URL,
} = require('../main.js');

test('allowlist: official hosts only, https only', () => {
  assert.equal(isAllowedUrl('Muse', 'https://muse.ai/chat'), true);
  assert.equal(isAllowedUrl('ChatGPT', 'https://auth.openai.com/login'), true);
  assert.equal(isAllowedUrl('Claude', 'https://chatgpt.com/'), false);
  assert.equal(isAllowedUrl('Muse', 'http://muse.ai/'), false);
  assert.equal(isAllowedUrl('Muse', 'https://muse.ai.evil.example/'), false);
  assert.equal(isAllowedUrl('Nope', 'https://muse.ai/'), false);
  assert.equal(isAllowedUrl('Muse', 'not a url'), false);
});

test('groups and tags are cleaned and capped', () => {
  assert.equal(cleanGroup('  Study   Group  '), 'Study Group');
  assert.equal(cleanGroup('x'.repeat(80)).length, 40);
  assert.deepEqual(cleanTags('Coding, exams, coding, , AI Tools'), ['coding', 'exams', 'ai-tools']);
  assert.deepEqual(cleanTags(['A', 'a', 'B']), ['a', 'b']);
  assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 8);
});

test('normalizeProfile allowlist-copies metadata, drops secrets', () => {
  const p = normalizeProfile({
    id: 'abc-123', name: ' Muse — Main ', service: 'Muse',
    group: 'Study', tags: ['coding'], pinned: 1, favorite: true,
    note: '  Exam prep\naccount  ',
    password: 'hunter2', token: 'secret', cookies: ['session=1'],
  });
  assert.deepEqual(Object.keys(p).sort(),
    ['createdAt', 'favorite', 'group', 'id', 'lastClearedAt', 'lastOpenedAt',
     'name', 'note', 'pinned', 'service', 'tags']);
  assert.equal(p.favorite, true);
  assert.equal(p.note, 'Exam prep\naccount');
  assert.equal(JSON.stringify(p).includes('hunter2'), false);
  // Notes are capped and control characters (except newlines) stripped.
  assert.equal(cleanNote('a\u0000b\u0007c\nd').includes('\u0000'), false);
  assert.equal(cleanNote('x'.repeat(900)).length, 500);
  assert.equal(normalizeProfile({ id: 'x', name: 'X', service: 'Muse' }).favorite, false);
  assert.equal(normalizeProfile({ id: 'x', name: 'X', service: 'Muse' }).note, '');
});

test('settings validation: accent enum, recent ids sanitized', () => {
  const s = cleanSettings(
    { accent: 'neon', onboarded: true, recentIds: ['ok-id', 'BAD ID!', 'ok-id', 42], evil: 1 },
    undefined
  );
  assert.equal(s.accent, 'mint');
  assert.equal(s.onboarded, true);
  assert.deepEqual(s.recentIds, ['ok-id']);
  assert.equal('evil' in s, false);
  assert.equal(cleanSettings({ accent: 'rose' }).accent, 'rose');
});

test('backup export carries metadata+vault only, no ids or secrets', () => {
  const backup = buildBackup(
    [{ id: 'abc-123', name: 'Main', service: 'Claude', group: 'Work', tags: ['x'], password: 'hunter2' }],
    [{ title: 'B', from: 'Claude', brief: 'hello', at: 1, token: 'secret' }],
    { accent: 'sky', onboarded: true, recentIds: ['abc-123'] }
  );
  const text = JSON.stringify(backup);
  assert.equal(backup.kind, 'multi-ai-switcher-backup');
  assert.equal('id' in backup.profiles[0], false);
  assert.equal(text.includes('hunter2'), false);
  assert.equal(text.includes('secret'), false);
  assert.equal(backup.vault[0].brief, 'hello');
});

test('backup import validates shape and mints fresh profile ids', () => {
  const backup = buildBackup(
    [{ id: 'abc-123', name: 'Main', service: 'Gemini', group: 'Study', tags: 'a,b' }],
    [], {}
  );
  const imported = sanitizeBackup(backup);
  assert.equal(imported.profiles.length, 1);
  assert.notEqual(imported.profiles[0].id, 'abc-123');
  assert.match(imported.profiles[0].id, /^[a-z0-9][a-z0-9-]{0,63}$/);
  assert.deepEqual(imported.profiles[0].tags, ['a', 'b']);
  assert.throws(() => sanitizeBackup({ kind: 'other' }), /Not a Multi AI Switcher backup/);
  assert.throws(
    () => sanitizeBackup({ kind: 'multi-ai-switcher-backup', version: 99, profiles: [] }),
    /newer version/
  );
  const filtered = sanitizeBackup({
    kind: 'multi-ai-switcher-backup', version: 1,
    profiles: [
      { name: 'Ok', service: 'Muse' },
      { name: 'Bad service', service: 'EvilAI' },
      { name: '', service: 'Muse' },
    ],
    vault: [{ brief: 'keep' }, { nope: true }],
  });
  assert.equal(filtered.profiles.length, 1);
  assert.equal(filtered.vault.length, 1);
});

test('settings: custom accent, font scale, compact, reminder validated', () => {
  const s = cleanSettings({
    accent: 'custom', customAccent: '#A1B2C3', fontScale: 110, compact: true,
    sessionReminderDays: 60, minimizeToTray: true, checkUpdatesOnLaunch: false,
    dismissedUpdateVersion: 'v1.3.0',
  });
  assert.equal(s.accent, 'custom');
  assert.equal(s.customAccent, '#a1b2c3');
  assert.equal(s.fontScale, 110);
  assert.equal(s.compact, true);
  assert.equal(s.sessionReminderDays, 60);
  assert.equal(s.minimizeToTray, true);
  assert.equal(s.checkUpdatesOnLaunch, false);
  assert.equal(s.dismissedUpdateVersion, '1.3.0');
  // Bad values fall back; CSS injection through the accent is impossible.
  const bad = cleanSettings({
    customAccent: 'red; } body { display:none', fontScale: 999,
    sessionReminderDays: 7, dismissedUpdateVersion: 'not-a-version',
  });
  assert.equal(bad.customAccent, '#7fc7a5');
  assert.equal(bad.fontScale, 100);
  assert.equal(bad.sessionReminderDays, 90);
  assert.equal(bad.dismissedUpdateVersion, '');
  assert.equal(cleanCustomAccent('#12ab34'), '#12ab34');
  assert.equal(cleanCustomAccent('url(evil)'), '#7fc7a5');
  // Defaults: update check on, tray-minimize off.
  const d = cleanSettings({});
  assert.equal(d.checkUpdatesOnLaunch, true);
  assert.equal(d.minimizeToTray, false);
});

test('crash-safe storage: atomic write, .bak fallback, self-heal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-test-'));
  try {
    const file = path.join(dir, 'profiles.json');
    writeJsonAtomic(file, [{ id: 'a' }]);
    assert.deepEqual(readJsonFile(file, []), [{ id: 'a' }]);
    writeJsonAtomic(file, [{ id: 'b' }]);
    assert.deepEqual(readJsonFile(file, []), [{ id: 'b' }]);
    // Previous good copy kept as backup; no temp files left behind.
    assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')), [{ id: 'a' }]);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['profiles.json', 'profiles.json.bak']);
    // Simulate a torn/corrupt main file: read falls back and restores it.
    fs.writeFileSync(file, '{"half-written', 'utf8');
    assert.deepEqual(readJsonFile(file, []), [{ id: 'a' }]);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [{ id: 'a' }]);
    // Both corrupt/missing -> fallback, never a throw.
    fs.writeFileSync(file, 'nope', 'utf8');
    fs.writeFileSync(`${file}.bak`, 'also nope', 'utf8');
    assert.deepEqual(readJsonFile(file, ['fallback']), ['fallback']);
    assert.equal(readJsonFile(path.join(dir, 'missing.json'), 42), 42);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prompt library cleaning: allowlist, kinds, caps, dedupe', () => {
  const items = cleanPrompts([
    { id: 'p1', kind: 'prompt', title: ' Debug ', body: 'Fix {{code}}', tags: 'Coding, debug',
      category: ' Coding ', password: 'hunter2' },
    { id: 'p1', kind: 'prompt', title: 'Dupe id', body: 'x' },
    { kind: 'snippet', title: 'Short', body: 'Be concise.' },
    { kind: 'evil', title: 'Bad kind', body: 'hi' },
    { title: 'No body' },
    { title: 'Empty body', body: '   ' },
    'garbage',
  ]);
  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'Debug');
  assert.deepEqual(items[0].tags, ['coding', 'debug']);
  assert.equal(JSON.stringify(items).includes('hunter2'), false);
  assert.equal(items[1].kind, 'snippet');
  assert.equal(items[2].kind, 'prompt'); // unknown kind coerced, not trusted
  assert.match(items[1].id, /^[a-z0-9][a-z0-9-]{0,63}$/);
  const md = promptsToMarkdown(items, new Date('2026-12-28T00:00:00Z'));
  assert.match(md, /# Prompt Library/);
  assert.match(md, /## 1\. Debug/);
  assert.match(md, /Fix \{\{code\}\}/);
});

test('vault Markdown export', () => {
  const md = vaultToMarkdown([
    { title: 'Study brief', from: 'Muse — Main', brief: 'Goal: pass.\nNext: revise.', at: 1767225600000 },
  ], new Date('2026-12-28T00:00:00Z'));
  assert.match(md, /# Context Vault/);
  assert.match(md, /## 1\. Study brief/);
  assert.match(md, /From: Muse — Main/);
  assert.match(md, /Goal: pass\./);
  assert.match(vaultToMarkdown([]), /No saved briefs yet/);
});

test('profile health: session age, never opened, reminder off', () => {
  const now = Date.UTC(2026, 11, 28);
  const day = 24 * 60 * 60 * 1000;
  const fresh = profileHealth(
    { id: 'a', createdAt: now - 5 * day, lastOpenedAt: now - day, lastClearedAt: 0 }, now, 90);
  assert.equal(fresh.level, 'ok');
  assert.equal(fresh.sessionAgeDays, 5);
  assert.equal(fresh.needsAttention, false);
  const stale = profileHealth(
    { id: 'b', createdAt: now - 200 * day, lastOpenedAt: now - day, lastClearedAt: 0 }, now, 90);
  assert.equal(stale.level, 'stale');
  assert.equal(stale.needsAttention, true);
  // Clearing data resets the session-age clock.
  const cleared = profileHealth(
    { id: 'b', createdAt: now - 200 * day, lastOpenedAt: now - day, lastClearedAt: now - 2 * day }, now, 90);
  assert.equal(cleared.level, 'ok');
  assert.equal(cleared.sessionAgeDays, 2);
  const never = profileHealth({ id: 'c', createdAt: now, lastOpenedAt: 0 }, now, 90);
  assert.equal(never.level, 'never-opened');
  const aging = profileHealth(
    { id: 'd', createdAt: now - 40 * day, lastOpenedAt: now - 35 * day }, now, 90);
  assert.equal(aging.level, 'aging');
  // Reminder off (0): old session alone does not nag.
  const off = profileHealth(
    { id: 'e', createdAt: now - 400 * day, lastOpenedAt: now - day }, now, 0);
  assert.equal(off.level, 'ok');
});

test('global search across profiles, vault and prompts', () => {
  const data = {
    profiles: [
      { id: 'a', name: 'Muse — Study', service: 'Muse', group: 'Study', tags: ['exams'] },
      { id: 'b', name: 'ChatGPT — Work', service: 'ChatGPT', group: 'Work', tags: [] },
    ],
    vault: [{ title: 'Chemistry brief', from: 'Muse', brief: 'Revise organic chemistry chapters', at: 1 }],
    prompts: [
      { id: 'p1', kind: 'prompt', title: 'Explain topic', category: 'Study', tags: [], body: 'Explain {{topic}}' },
      { id: 's1', kind: 'snippet', title: 'Concise', category: '', tags: [], body: 'Be concise about chemistry' },
    ],
  };
  assert.deepEqual(globalSearch(data, '  ').results, []);
  const chem = globalSearch(data, 'chemistry');
  assert.deepEqual(chem.results.map((r) => r.type), ['vault', 'snippet']);
  assert.match(chem.results[0].snippet, /chemistry/i);
  const study = globalSearch(data, 'study');
  assert.deepEqual(study.results.map((r) => r.type), ['profile', 'prompt']);
  // All words must match.
  assert.equal(globalSearch(data, 'Muse exams').results.length, 1);
  assert.equal(globalSearch(data, 'Muse nonexistent').results.length, 0);
});

test('local stats: record opens, summary windows, cleaning', () => {
  const now = Date.UTC(2026, 11, 28, 12);
  let stats = cleanStats({});
  stats = recordOpen(stats, { id: 'a', service: 'Muse' }, now);
  stats = recordOpen(stats, { id: 'a', service: 'Muse' }, now - 3 * 24 * 60 * 60 * 1000);
  stats = recordOpen(stats, { id: 'b', service: 'ChatGPT' }, now - 20 * 24 * 60 * 60 * 1000);
  assert.equal(stats.totalOpens, 3);
  const summary = statsSummary({
    profiles: [
      { id: 'a', name: 'A', service: 'Muse' },
      { id: 'b', name: 'B', service: 'ChatGPT' },
    ],
    vault: [{ brief: 'x' }],
    prompts: [{ kind: 'prompt' }, { kind: 'snippet' }, { kind: 'snippet' }],
    stats,
  }, now);
  assert.equal(summary.opensLast7Days, 2);
  assert.equal(summary.opensLast30Days, 3);
  assert.equal(summary.mostUsedProfile.id, 'a');
  assert.deepEqual(summary.opensByService, { Muse: 2, ChatGPT: 1 });
  assert.equal(summary.promptCount, 1);
  assert.equal(summary.snippetCount, 2);
  // Garbage in storage cannot poison the summary.
  const dirty = cleanStats({
    totalOpens: 'lots', opensByProfile: { 'bad id!': 5, ok: 2 },
    opensByService: { Muse: 1, EvilAI: 99 }, dailyOpens: { '2026-12-28': 2, junk: 3 },
  });
  assert.equal(dirty.totalOpens, 0);
  assert.deepEqual(dirty.opensByProfile, { ok: 2 });
  assert.deepEqual(dirty.opensByService, { Muse: 1 });
  assert.deepEqual(dirty.dailyOpens, { '2026-12-28': 2 });
});

test('update check: version compare and release evaluation (no install)', () => {
  assert.equal(compareVersions('1.2.0', '1.1.9'), 1);
  assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
  assert.equal(compareVersions('1.2.0-beta.1', '1.2.0'), -1);
  assert.equal(compareVersions('garbage', '1.0.0'), null);
  const newer = evaluateRelease(
    { tag_name: 'v1.3.0', name: 'Release 1.3', published_at: '2027-01-01T00:00:00Z',
      html_url: 'https://github.com/ShahriarRifat2621128/multi-ai-switcher/releases/tag/v1.3.0' },
    '1.2.0', 200);
  assert.equal(newer.status, 'update-available');
  assert.equal(newer.latestVersion, '1.3.0');
  assert.match(newer.message, /Nothing was downloaded/);
  const same = evaluateRelease({ tag_name: 'v1.2.0', html_url: UPDATE_RELEASES_URL }, '1.2.0', 200);
  assert.equal(same.status, 'up-to-date');
  // No repo / no releases yet is a calm state, not an error.
  assert.equal(evaluateRelease(null, '1.2.0', 404).status, 'no-releases');
  assert.equal(evaluateRelease({}, '1.2.0', 200).status, 'no-releases');
  assert.equal(evaluateRelease(null, '1.2.0', 500).status, 'unavailable');
  // A hostile html_url can never redirect the user elsewhere.
  const evil = evaluateRelease(
    { tag_name: 'v9.9.9', html_url: 'https://evil.example/phish' }, '1.2.0', 200);
  assert.equal(evil.url, UPDATE_RELEASES_URL);
  assert.equal(sanitizeReleaseUrl('javascript:alert(1)'), UPDATE_RELEASES_URL);
  assert.equal(
    sanitizeReleaseUrl('https://github.com/ShahriarRifat2621128/multi-ai-switcher/releases'),
    'https://github.com/ShahriarRifat2621128/multi-ai-switcher/releases');
});

test('backup carries prompts too, still no secrets or profile ids', () => {
  const backup = buildBackup(
    [{ id: 'abc-123', name: 'Main', service: 'Claude' }],
    [],
    {},
    [{ id: 'p1', kind: 'prompt', title: 'T', body: 'B', token: 'secret' }]
  );
  assert.equal(backup.prompts.length, 1);
  assert.equal(JSON.stringify(backup).includes('secret'), false);
  const imported = sanitizeBackup(backup);
  assert.equal(imported.prompts.length, 1);
  assert.equal(imported.prompts[0].title, 'T');
  // Old backups without a prompts field still import.
  const old = sanitizeBackup({ kind: 'multi-ai-switcher-backup', version: 1, profiles: [], vault: [] });
  assert.deepEqual(old.prompts, []);
});

test('shortcut mapping: existing + new desktop shortcuts', () => {
  const key = (k, extra) => shortcutForInput({ type: 'keyDown', key: k, control: true, ...extra }, 'linux');
  assert.deepEqual(key('1'), { type: 'switch', index: 0 });
  assert.deepEqual(key('Tab'), { type: 'cycle', direction: 1 });
  assert.deepEqual(key('Tab', { shift: true }), { type: 'cycle', direction: -1 });
  assert.deepEqual(key('k'), { type: 'search' });
  assert.deepEqual(key('K', { shift: true }), { type: 'global-search' });
  assert.deepEqual(key('V', { shift: true }), { type: 'vault' });
  assert.deepEqual(key('P', { shift: true }), { type: 'prompts' });
  assert.deepEqual(key('H', { shift: true }), { type: 'home' });
  assert.deepEqual(key('n'), { type: 'new-profile' });
  assert.equal(key('v'), null); // plain Ctrl+V paste stays untouched
  assert.equal(shortcutForInput({ type: 'keyUp', key: 'k', control: true }, 'linux'), null);
  assert.equal(shortcutForInput({ type: 'keyDown', key: 'k' }, 'linux'), null);
  // macOS uses Cmd (except Ctrl+Tab).
  assert.deepEqual(
    shortcutForInput({ type: 'keyDown', key: 'k', meta: true, shift: true }, 'darwin'),
    { type: 'global-search' });
});

test('app menu and tray templates: switch, vault, prompts, quit', () => {
  const profiles = [
    { id: 'a', name: 'Muse — Main', service: 'Muse' },
    { id: 'b', name: 'Gemini — Study', service: 'Gemini' },
  ];
  const actions = [];
  const onAction = (a) => actions.push(a);
  const menu = buildAppMenuTemplate(profiles, 'a', onAction);
  const labels = JSON.stringify(menu, (k, v) => (k === 'click' ? undefined : v));
  for (const expected of ['Profiles', 'Muse — Main (Muse)', 'Context Vault',
    'Prompt Library', 'Global Search', 'Check for Updates']) {
    assert.match(labels, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  const profilesMenu = menu.find((m) => m.label === 'Profiles');
  assert.equal(profilesMenu.submenu[0].checked, true);
  profilesMenu.submenu[1].click();
  assert.deepEqual(actions.at(-1), { type: 'open-profile', id: 'b' });

  const tray = buildTrayMenuTemplate(profiles, 'b', onAction);
  const trayLabels = tray.map((m) => m.label);
  for (const expected of ['Context Vault', 'Prompt Library', 'Quit']) {
    assert.ok(trayLabels.includes(expected), `tray has ${expected}`);
  }
  tray.find((m) => m.label === 'Quit').click();
  assert.deepEqual(actions.at(-1), { type: 'quit' });
  tray.find((m) => m.label === 'Prompt Library').click();
  assert.deepEqual(actions.at(-1), { type: 'prompts' });
  // Empty profile list still yields a usable menu.
  const empty = buildTrayMenuTemplate([], null, onAction);
  assert.equal(empty.find((m) => m.label === 'Switch Profile').submenu[0].enabled, false);
});

test('usage streaks: current (today/yesterday anchor), longest, gaps, leap day', () => {
  const daily = {
    '2026-12-24': 1, '2026-12-25': 2, '2026-12-26': 1, // run of 3
    '2026-12-28': 4, // gap, then today
  };
  // Local noon so the local calendar day is the 28th in any timezone the
  // test could run in west of UTC+12; construct via local Date parts.
  const now = new Date(2026, 11, 28, 12).getTime();
  const s = usageStreaks(daily, now);
  assert.equal(s.currentStreak, 1);
  assert.equal(s.longestStreak, 3);
  assert.equal(s.activeDays, 4);
  assert.equal(s.activeToday, true);
  assert.equal(s.opensToday, 4);
  assert.equal(s.lastActiveDay, '2026-12-28');
  // No open today yet: yesterday-anchored streak is still alive.
  const yesterday = usageStreaks(
    { '2026-12-26': 1, '2026-12-27': 1 }, now);
  assert.equal(yesterday.currentStreak, 2);
  assert.equal(yesterday.activeToday, false);
  // Two-day gap: streak is over, longest is remembered.
  const broken = usageStreaks({ '2026-12-20': 1, '2026-12-21': 1 }, now);
  assert.equal(broken.currentStreak, 0);
  assert.equal(broken.longestStreak, 2);
  // Month/year + leap-day boundaries count as consecutive.
  const leap = usageStreaks(
    { '2028-02-28': 1, '2028-02-29': 1, '2028-03-01': 1 },
    new Date(2028, 2, 1, 12).getTime());
  assert.equal(leap.currentStreak, 3);
  const newYear = usageStreaks(
    { '2026-12-31': 1, '2027-01-01': 1 }, new Date(2027, 0, 1, 12).getTime());
  assert.equal(newYear.currentStreak, 2);
  // Garbage keys / impossible dates / zero counts never count.
  const dirty = usageStreaks(
    { '2026-02-31': 5, junk: 3, '2026-12-28': 0 }, now);
  assert.equal(dirty.activeDays, 0);
  assert.equal(dirty.currentStreak, 0);
  // Summary surfaces streaks + favorites + macro uses.
  const summary = statsSummary({
    profiles: [
      { id: 'a', name: 'A', service: 'Muse', favorite: true, note: 'hi' },
      { id: 'b', name: 'B', service: 'Gemini' },
    ],
    vault: [], prompts: [],
    stats: { dailyOpens: daily, macroUses: 7 },
  }, now);
  assert.equal(summary.currentStreak, 1);
  assert.equal(summary.longestStreak, 3);
  assert.equal(summary.favoriteCount, 1);
  assert.equal(summary.notedCount, 1);
  assert.equal(summary.macroUses, 7);
});

test('keyboard macros: combo cleaning, reserved keys, matching', () => {
  assert.equal(cleanCombo('Ctrl+Shift+M'), 'ctrl+shift+m');
  assert.equal(cleanCombo('command+option+j'), 'cmd+alt+j');
  assert.equal(cleanCombo('alt+1'), 'alt+1');
  assert.equal(cleanCombo('ctrl+alt+f5'), 'ctrl+alt+f5');
  // Plain typing / shift-only is never hijacked.
  assert.equal(cleanCombo('m'), '');
  assert.equal(cleanCombo('shift+m'), '');
  // Built-in shortcuts and editing keys cannot be shadowed.
  for (const combo of ['ctrl+1', 'ctrl+k', 'ctrl+shift+k', 'ctrl+b', 'ctrl+n',
    'ctrl+c', 'ctrl+v', 'cmd+shift+p', 'alt+f4']) {
    assert.equal(cleanCombo(combo), '', combo);
    assert.equal(isReservedCombo(combo), true, combo);
  }
  assert.equal(cleanCombo('ctrl+shift+tab'), ''); // tab is not a macro key
  assert.equal(cleanCombo('ctrl+hyper+m'), '');

  const macros = cleanMacros([
    { id: 'm1', name: 'Open study', combo: 'ctrl+shift+m', action: 'open-profile', targetId: 'abc-123' },
    { id: 'm2', name: 'Dupe combo', combo: 'ctrl+shift+m', action: 'home' },
    { id: 'm3', name: 'No target', combo: 'ctrl+shift+j', action: 'open-profile' },
    { id: 'm4', name: 'Bad action', combo: 'ctrl+shift+u', action: 'run-shell' },
    { name: 'Copy snippet', combo: 'alt+s', action: 'copy-prompt', targetId: 'p1', enabled: false },
    'garbage',
  ]);
  assert.equal(macros.length, 2);
  assert.equal(macros[0].name, 'Open study');
  assert.equal(macros[1].enabled, false);
  // Matching: enabled only, exact modifiers, keyDown only.
  const hit = macroForInput(macros,
    { type: 'keyDown', key: 'M', control: true, shift: true });
  assert.equal(hit.id, 'm1');
  assert.equal(macroForInput(macros,
    { type: 'keyDown', key: 'm', control: true }), null);
  assert.equal(macroForInput(macros,
    { type: 'keyUp', key: 'm', control: true, shift: true }), null);
  assert.equal(macroForInput(macros,
    { type: 'keyDown', key: 's', alt: true }), null); // disabled
  assert.equal(macroForInput(macros,
    { type: 'keyDown', key: 'Shift', shift: true }), null);
});

test('settings: language + auto-launch defaults and validation', () => {
  const d = cleanSettings({});
  assert.equal(d.language, 'en'); // English default
  assert.equal(d.autoLaunch, false); // off by default
  assert.equal(cleanSettings({ language: 'bn' }).language, 'bn');
  assert.equal(cleanSettings({ language: 'fr' }).language, 'en');
  assert.equal(cleanSettings({ autoLaunch: true }).autoLaunch, true);
  // Platform-honest auto-launch support.
  assert.equal(autoLaunchSupport('win32', true).supported, true);
  assert.equal(autoLaunchSupport('darwin', true).supported, true);
  assert.equal(autoLaunchSupport('win32', false).supported, false); // dev run
  const linux = autoLaunchSupport('linux', true);
  assert.equal(linux.supported, false);
  assert.match(linux.reason, /autostart/);
});

test('backup carries notes, favorites and macros (targets remapped)', () => {
  const backup = buildBackup(
    [
      { id: 'abc-123', name: 'Main', service: 'Claude', favorite: true, note: 'exam prep' },
      { id: 'def-456', name: 'Work', service: 'Gemini' },
    ],
    [],
    { language: 'bn', autoLaunch: true },
    [{ id: 'p1', kind: 'snippet', title: 'Concise', body: 'Be concise.' }],
    [
      { id: 'm1', name: 'Open main', combo: 'ctrl+shift+m', action: 'open-profile', targetId: 'abc-123' },
      { id: 'm2', name: 'Copy', combo: 'alt+s', action: 'copy-prompt', targetId: 'p1' },
      { id: 'm3', name: 'Dangling', combo: 'alt+d', action: 'open-profile', targetId: 'nope-999' },
      { id: 'm4', name: 'Home', combo: 'alt+h', action: 'home' },
    ]
  );
  const text = JSON.stringify(backup);
  assert.equal(text.includes('abc-123'), false); // profile ids never exported
  assert.equal(backup.profiles[0].favorite, true);
  assert.equal(backup.profiles[0].note, 'exam prep');
  assert.equal(backup.macros.length, 3); // dangling target dropped
  assert.equal(backup.macros[0].targetIndex, 0);

  const imported = sanitizeBackup(backup);
  assert.equal(imported.profiles[0].favorite, true);
  assert.equal(imported.profiles[0].note, 'exam prep');
  assert.equal(imported.settings.language, 'bn');
  assert.equal(imported.macros.length, 3);
  const openMacro = imported.macros.find((m) => m.action === 'open-profile');
  assert.equal(openMacro.targetId, imported.profiles[0].id); // fresh id
  // Old backups without macros/notes still import cleanly.
  const old = sanitizeBackup({
    kind: 'multi-ai-switcher-backup', version: 1,
    profiles: [{ name: 'Ok', service: 'Muse' }], vault: [],
  });
  assert.deepEqual(old.macros, []);
  assert.equal(old.profiles[0].note, '');
  assert.equal(old.profiles[0].favorite, false);
});

test('global search finds profile notes and favorites', () => {
  const data = {
    profiles: [
      { id: 'a', name: 'Muse — Study', service: 'Muse', note: 'chemistry exam prep', favorite: true },
      { id: 'b', name: 'ChatGPT — Work', service: 'ChatGPT' },
    ],
    vault: [], prompts: [],
  };
  const byNote = globalSearch(data, 'chemistry');
  assert.equal(byNote.results.length, 1);
  assert.equal(byNote.results[0].id, 'a');
  assert.match(byNote.results[0].snippet, /chemistry/i);
  assert.match(byNote.results[0].subtitle, /favorite/);
  assert.equal(globalSearch(data, 'favorite').results.length, 1);
});

test('LRU eviction pick: lazy cap preserved, active never evicted', () => {
  assert.equal(MAX_LIVE_VIEWS, 4);
  const recency = ['a', 'b', 'c', 'd'];
  assert.equal(pickEvictionVictim(recency, recency, 'd', 4), null); // at cap
  assert.equal(pickEvictionVictim([...recency, 'e'], [...recency, 'e'], 'e', 4), 'a');
  // Active is oldest: skip it, evict the next least-recently-shown.
  assert.equal(pickEvictionVictim(recency.concat('e'), recency.concat('e'), 'a', 4), 'b');
  // Stale recency entries that are no longer live are ignored.
  assert.equal(pickEvictionVictim(['gone', 'a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd', 'e'], 'e', 4), 'a');
});


test('version is unified at 1.3.0 (Electron package = Android versionName)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.3.0');
  const gradle = fs.readFileSync(path.join(
    __dirname, '..', '..', 'android', 'app', 'build.gradle'), 'utf8');
  assert.match(gradle, /versionName '1\.3\.0'/);
  assert.match(gradle, /versionCode 4/);
});

test('vault history: old briefs migrate, edits append, cap + dedupe hold', () => {
  const [migrated] = cleanVaultItems([
    { title: 'B', from: 'Claude', brief: 'v1 text', at: 1000, token: 'secret' },
  ]);
  assert.match(migrated.id, /^v-[a-f0-9]{24}$/);
  assert.deepEqual(migrated.versions, [{ at: 1000, brief: 'v1 text', from: 'Claude' }]);
  assert.equal(JSON.stringify(migrated).includes('secret'), false);
  // Editing the brief appends a version; the previous text is kept.
  const [edited] = cleanVaultItems([{ ...migrated, brief: 'v2 text', at: 2000 }]);
  assert.equal(edited.id, migrated.id);
  assert.deepEqual(edited.versions.map((v) => v.brief), ['v1 text', 'v2 text']);
  // Consecutive duplicates collapse and history caps at 20.
  const many = Array.from({ length: 50 }, (_, i) => ({
    at: i, brief: `text ${Math.floor(i / 2)}`, from: '',
  }));
  const [capped] = cleanVaultItems([
    { id: 'brief-1', title: 'B', brief: 'text 24', at: 99, versions: many },
  ]);
  assert.equal(capped.versions.length, VAULT_MAX_VERSIONS);
  assert.equal(capped.versions[capped.versions.length - 1].brief, 'text 24');
  // Backup export keeps history but never the local vault id.
  const backup = buildBackup([], [edited], {});
  assert.equal('id' in backup.vault[0], false);
  assert.equal(backup.vault[0].versions.length, 2);
  const restored = sanitizeBackup(backup);
  assert.equal(restored.vault[0].versions.length, 2);
});

test('prompt pack: export is web+schema shaped, import merges safely', () => {
  const pack = buildPromptPack([
    { id: 'p1', kind: 'prompt', title: 'Explain simply', body: 'Explain {{topic}}',
      tags: ['study'], category: 'Study', pinned: true, useCount: 9 },
    { id: 'p2', kind: 'snippet', title: 'Sign-off', body: 'Thanks!' },
  ], new Date('2026-12-28T00:00:00Z'));
  assert.equal(pack.type, 'prompt-pack');
  assert.equal(pack.version, 1);
  assert.equal(pack.schemaVersion, 1);
  assert.equal(pack.items.length, 2);
  assert.deepEqual(pack.prompts, pack.items);
  assert.match(pack.items[0].id, /^[a-z0-9][a-z0-9-]{0,63}$/);
  assert.equal(JSON.stringify(pack).includes('useCount'), false);

  // Web shape, reference shape and bare array all import.
  for (const data of [pack, { schemaVersion: 1, name: 'x', prompts: pack.prompts },
                      pack.items]) {
    const parsed = parsePromptPack(data);
    assert.equal(parsed.items.length, 2);
    assert.equal(parsed.skipped, 0);
  }
  // Wrong/newer packs throw; secret-shaped items are skipped, not imported.
  assert.throws(() => parsePromptPack({ type: 'backup', items: [] }), /Not a prompt pack/);
  assert.throws(() => parsePromptPack({ schemaVersion: 99, prompts: [] }), /newer version/);
  const mixed = parsePromptPack({ type: 'prompt-pack', version: 1, items: [
    { kind: 'prompt', title: 'Good', body: 'Hello {{name}}' },
    { kind: 'prompt', title: 'Bad', body: 'password: hunter2' },
    { kind: 'macro', title: 'Macro text', body: 'Plan my day' },
    { title: '', body: 'x' },
  ] });
  assert.equal(mixed.items.length, 2);
  assert.equal(mixed.skipped, 2);
  assert.equal(mixed.items[1].kind, 'prompt'); // macro text kept as a prompt

  // Merge dedupes by kind+title+body and keeps existing items.
  const existing = cleanPrompts([{ id: 'keep', kind: 'prompt', title: 'Good', body: 'Hello {{name}}' }]);
  const merged = mergePromptPack(existing, mixed.items);
  assert.equal(merged.added, 1);
  assert.equal(merged.duplicates, 1);
  assert.equal(merged.prompts.length, 2);
  assert.ok(merged.prompts.some((x) => x.id === 'keep'));
});

'use strict';
/*
 * Backup export/import validation.
 *
 * Desktop (Electron main) exposes pure buildBackup/sanitizeBackup
 * helpers, so those are tested at runtime here, beyond the basics in
 * electron/test/main.test.js: wrong-shape rejection, unknown/secret
 * fields dropped by allowlist-copy, caps, macro target remapping when
 * a profile in the middle is invalid, and a full round-trip.
 *
 * Web (index.html) and Android (ProfileStore.kt) have no Node-callable
 * validator, so their checks below are static source-contract checks
 * and are labelled as such: they pin that the export shapes exclude
 * PIN/cookies/sessions and that import validates/caps before applying.
 * They do NOT prove runtime behaviour on a browser or a phone — that
 * still needs the CI/device pass described in RELEASE_NOTES.md.
 *
 * Backup formats are per-platform (web version:4, desktop kind/version,
 * Android backupVersion) and are not a cross-platform interchange
 * format; the desktop validator rejecting a web-shaped file is pinned
 * below so the docs can say so honestly.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');
const { buildBackup, sanitizeBackup } = require('../electron/main.js');

const KIND = 'multi-ai-switcher-backup';
const FAKE = 'hunter2' + 'secretvalue'; // synthetic fixture only

test('desktop backup: non-objects and wrong kind are rejected, never half-imported', () => {
  for (const bad of [null, undefined, 42, 'backup', [], {}, { kind: 'other' },
    { app: 'multi-ai-switcher', version: 4, profiles: [] }]) { // web-shaped file
    assert.throws(() => sanitizeBackup(bad), /Not a Multi AI Switcher backup/);
  }
});

test('desktop backup: future versions rejected, missing/old version still imports', () => {
  assert.throws(
    () => sanitizeBackup({ kind: KIND, version: 2, profiles: [] }), /newer version/);
  assert.throws(
    () => sanitizeBackup({ kind: KIND, version: '99', profiles: [] }), /newer version/);
  const old = sanitizeBackup({ kind: KIND, profiles: [{ name: 'Main', service: 'Muse' }] });
  assert.equal(old.profiles.length, 1);
  assert.deepEqual(old.vault, []);
  assert.deepEqual(old.prompts, []);
  assert.deepEqual(old.macros, []);
});

test('desktop backup: unknown and secret-shaped fields are dropped everywhere', () => {
  const imported = sanitizeBackup({
    kind: KIND, version: 1,
    pinHash: FAKE, cookies: ['session=' + FAKE], token: FAKE,
    profiles: [{
      name: 'Main', service: 'Claude', note: 'exam prep', favorite: true,
      password: FAKE, token: FAKE, cookie: FAKE, id: 'old-partition-id',
    }],
    vault: [{ title: 'B', from: 'Claude', brief: 'hello', at: 1, token: FAKE }],
    prompts: [{ id: 'p1', kind: 'prompt', title: 'T', body: 'B', apiKey: FAKE }],
    settings: { accent: 'sky', pinHash: FAKE, evil: FAKE },
  });
  const text = JSON.stringify(imported);
  assert.ok(!text.includes(FAKE));
  assert.ok(!text.includes('old-partition-id')); // fresh id minted instead
  assert.equal(imported.profiles[0].note, 'exam prep');
  assert.equal(imported.profiles[0].favorite, true);
  assert.equal(imported.settings.accent, 'sky');
  assert.ok(!('pinHash' in imported.settings));
  assert.ok(!('evil' in imported.settings));
});

test('desktop backup: invalid profiles skipped, macro targetIndex still points right', () => {
  const imported = sanitizeBackup({
    kind: KIND, version: 1,
    profiles: [
      { name: 'First', service: 'Muse' },
      { name: 'Bad service', service: 'EvilAI' },   // dropped, position kept
      { name: '', service: 'Muse' },               // dropped
      { name: 'Fourth', service: 'Gemini' },
      null,
      'junk',
    ],
    prompts: [{ id: 'keep-me', kind: 'prompt', title: 'T', body: 'B' }],
    macros: [
      { name: 'Open fourth', combo: 'ctrl+shift+4', action: 'open-profile', targetIndex: 3 },
      { name: 'Open dropped', combo: 'ctrl+shift+5', action: 'open-profile', targetIndex: 1 },
      { name: 'Open nowhere', combo: 'ctrl+shift+6', action: 'open-profile', targetIndex: 99 },
      { name: 'Copy kept', combo: 'ctrl+alt+c', action: 'copy-prompt', targetId: 'keep-me' },
      { name: 'Copy missing', combo: 'ctrl+alt+v', action: 'copy-prompt', targetId: 'nope' },
      { name: 'Go home', combo: 'ctrl+shift+m', action: 'home' },
      { name: 'Bad combo', combo: 'ctrl+c', action: 'home' }, // reserved editing key
    ],
  });
  assert.deepEqual(imported.profiles.map((p) => p.name), ['First', 'Fourth']);
  const byName = Object.fromEntries(imported.macros.map((m) => [m.name, m]));
  assert.equal(byName['Open fourth'].targetId, imported.profiles[1].id);
  assert.ok(!('Open dropped' in byName));
  assert.ok(!('Open nowhere' in byName));
  assert.equal(byName['Copy kept'].targetId, 'keep-me');
  assert.ok(!('Copy missing' in byName));
  assert.ok('Go home' in byName);
  assert.ok(!('Bad combo' in byName));
});

test('desktop backup: caps on profiles, vault, prompts, names, notes and tags', () => {
  const imported = sanitizeBackup({
    kind: KIND, version: 1,
    profiles: Array.from({ length: 250 }, (_, i) => ({
      name: 'P' + i + 'x'.repeat(80), service: 'Muse',
      note: 'n'.repeat(900), tags: Array.from({ length: 20 }, (_, j) => 't' + j),
    })),
    vault: Array.from({ length: 250 }, (_, i) => ({
      title: 'T'.repeat(200), from: 'F'.repeat(200), brief: 'brief ' + i, at: i,
    })),
    prompts: [
      { id: 'dup', kind: 'prompt', title: 'A', body: 'one' },
      { id: 'dup', kind: 'snippet', title: 'B', body: 'two' }, // duplicate id
      { id: 'bad kind', kind: 'evil', title: 'C', body: 'three' },
      { id: 'empty', kind: 'prompt', title: 'D', body: '   ' },
      null,
    ],
  });
  assert.equal(imported.profiles.length, 200);
  assert.ok(imported.profiles.every((p) => p.name.length <= 60));
  assert.ok(imported.profiles.every((p) => p.note.length <= 500));
  assert.ok(imported.profiles.every((p) => p.tags.length <= 8));
  assert.equal(imported.vault.length, 200);
  assert.ok(imported.vault.every((v) => v.title.length <= 120 && v.from.length <= 120));
  assert.deepEqual(imported.prompts.map((p) => p.title), ['A', 'C']);
  assert.equal(imported.prompts[1].kind, 'prompt'); // unknown kind coerced
});

test('desktop backup: bad settings fall back instead of importing raw values', () => {
  const imported = sanitizeBackup({
    kind: KIND, version: 1, profiles: [],
    settings: {
      accent: 'url(evil)', customAccent: 'red; } body{display:none',
      fontScale: 999, sessionReminderDays: 7, language: 'xx',
      autoLaunch: 'yes', recentIds: ['ok-id', 'BAD ID!', 42, 'ok-id'],
    },
  });
  assert.equal(imported.settings.accent, 'mint');
  assert.equal(imported.settings.customAccent, '#7fc7a5');
  assert.equal(imported.settings.fontScale, 100);
  assert.equal(imported.settings.sessionReminderDays, 90);
  assert.equal(imported.settings.language, 'en');
  assert.deepEqual(imported.settings.recentIds, ['ok-id']);
});

test('desktop backup: export filters invalid profiles and dangling macros, carries no ids', () => {
  const backup = buildBackup(
    [
      { id: 'abc-123', name: 'Main', service: 'Claude', password: FAKE },
      { id: 'bad id!', name: 'Nope', service: 'Muse' },
      { id: 'def-456', name: 'Other', service: 'EvilAI' },
    ],
    [{ title: 'B', brief: 'hello', token: FAKE }],
    { accent: 'sky', pinHash: FAKE },
    [{ id: 'p1', kind: 'prompt', title: 'T', body: 'B', token: FAKE }],
    [
      { name: 'Open main', combo: 'ctrl+shift+1', action: 'open-profile', targetId: 'abc-123' },
      { name: 'Open filtered', combo: 'ctrl+shift+2', action: 'open-profile', targetId: 'def-456' },
      { name: 'Copy prompt', combo: 'ctrl+alt+p', action: 'copy-prompt', targetId: 'p1' },
    ],
  );
  assert.equal(backup.kind, KIND);
  assert.equal(backup.version, 1);
  assert.match(backup.exportedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(backup.profiles.map((p) => p.name), ['Main']);
  assert.ok(!('id' in backup.profiles[0]));
  assert.deepEqual(backup.macros.map((m) => m.name), ['Open main', 'Copy prompt']);
  assert.equal(backup.macros[0].targetIndex, 0); // index, never the partition id
  assert.ok(!JSON.stringify(backup).includes(FAKE));
  assert.ok(!JSON.stringify(backup).includes('abc-123'));
});

test('desktop backup: round-trip preserves metadata, resets session state', () => {
  const backup = buildBackup(
    [{ id: 'abc-123', name: 'Claude — Study', service: 'Claude', group: 'Study',
       tags: ['exam'], favorite: true, note: 'renews on the 5th',
       createdAt: 123, lastOpenedAt: 456 }],
    [{ title: 'Brief', from: 'Claude', brief: 'GOAL / TOPIC:\nShip it', at: 789 }],
    { accent: 'amber', language: 'bn' },
    [{ id: 'p1', kind: 'snippet', title: 'Hi', body: 'Hello {{name}}' }],
    [],
  );
  const imported = sanitizeBackup(JSON.parse(JSON.stringify(backup)));
  assert.equal(imported.profiles.length, 1);
  const p = imported.profiles[0];
  assert.equal(p.name, 'Claude — Study');
  assert.equal(p.service, 'Claude');
  assert.equal(p.group, 'Study');
  assert.deepEqual(p.tags, ['exam']);
  assert.equal(p.favorite, true);
  assert.equal(p.note, 'renews on the 5th');
  assert.notEqual(p.id, 'abc-123');       // fresh empty session partition
  assert.equal(p.lastOpenedAt, 0);        // starts signed out
  assert.ok(p.lastClearedAt > 0);
  assert.equal(imported.vault[0].brief, 'GOAL / TOPIC:\nShip it');
  assert.equal(imported.prompts[0].body, 'Hello {{name}}');
  assert.equal(imported.settings.accent, 'amber');
  assert.equal(imported.settings.language, 'bn');
});

test('web backup contract (static): export excludes PIN, import validates and caps', () => {
  const html = readRepo('index.html');
  const exportAt = html.indexOf('$("backupExport").onclick');
  assert.ok(exportAt > 0, 'web backup export handler present');
  const exportBlock = html.slice(exportAt, exportAt + 1600);
  assert.match(exportBlock, /app:"multi-ai-switcher",version:4/);
  assert.ok(!/pin/i.test(exportBlock.replace(/PIN not included/g, '')),
    'web backup export must not include the PIN or its hash');
  const importAt = html.indexOf('$("backupImport").onchange');
  assert.ok(importAt > exportAt, 'web backup import handler present');
  const importBlock = html.slice(importAt, importAt + 10000);
  assert.match(importBlock, /Array\.isArray\(data\.profiles\)/); // shape gate
  // Replace-all always confirms with a counts summary, even when the
  // clear/delete confirm setting is off (stronger than confirmIfNeeded).
  assert.match(importBlock, /if\(!confirm\("Replace everything on this device/);
  assert.match(importBlock, /366\*86400000/);                    // stats pruned to 366 days
  assert.match(importBlock, /data\.macros\.slice\(0,24\)/);      // macro cap
  assert.match(importBlock, /macroConflict\(/);                  // macro conflicts rejected
  assert.match(importBlock, /slice\(0,8000\)/);                  // library body cap
  assert.match(importBlock, /not a valid Multi AI Switcher backup/);
});

test('android backup contract (static): export excludes PIN/sessions, import validates first', () => {
  const store = readRepo(
    'android/app/src/main/java/com/shahriarrifat/multiaiswitcher/ProfileStore.kt');
  const main = readRepo(
    'android/app/src/main/java/com/shahriarrifat/multiaiswitcher/MainActivity.kt');
  const exportAt = store.indexOf('fun exportJson');
  const importAt = store.indexOf('fun importJson');
  assert.ok(exportAt > 0 && importAt > exportAt);
  const exportBlock = store.slice(exportAt, importAt);
  assert.match(exportBlock, /"backupVersion", 1/);
  assert.ok(!/\.put\("(?:pin|pinHash|cookie|cookies|token|session)"/i.test(exportBlock),
    'Android backup export must not include PIN hash, cookies or tokens');
  const importBlock = store.slice(importAt, importAt + 7000);
  assert.match(importBlock, /optJSONArray\("profiles"\)/);
  assert.match(importBlock, /service !in services/);        // unknown services skipped
  assert.match(importBlock, /imported\.size >= MAX_PROFILES/); // 8-profile cap
  assert.match(importBlock, /usedSlots/);                   // slot de-duplication
  assert.match(importBlock, /No usable profiles in this backup file/);
  // File-size cap + validate-before-apply in the activity.
  assert.match(main, /MAX_BACKUP_BYTES = 512 \* 1024/);
  assert.match(main, /importJson\(this, raw, apply = false\)/);
  assert.match(main, /importJson\(this, json, apply = true\)/);
});

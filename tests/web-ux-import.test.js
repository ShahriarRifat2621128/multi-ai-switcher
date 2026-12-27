'use strict';
/*
 * Web UX polish wave: import/export robustness + empty/error/a11y contracts.
 *
 * The pure import guards (fmtBytes / importFileProblem / parseImportJSON)
 * are extracted from index.html and run for real below. The handler-level
 * checks are static source contracts (no browser here): they pin that each
 * import validates before mutating, confirms before replacing, reports a
 * persistent inline status, and that a failed backup write rolls back.
 * They do NOT prove rendered behaviour — that still needs a browser pass.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');

const html = readRepo('index.html');

function extractFn(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.ok(start > 0, name + ' present in index.html');
  let depth = 0;
  for (let i = html.indexOf('{', start); i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('unbalanced braces extracting ' + name);
}
const guards = new Function(
  [extractFn('fmtBytes'), extractFn('importFileProblem'), extractFn('parseImportJSON'),
   'return { fmtBytes, importFileProblem, parseImportJSON };'].join('\n'))();
const { fmtBytes, importFileProblem, parseImportJSON } = guards;
const MB = 1024 * 1024;

test('fmtBytes: human sizes for oversize messages', () => {
  assert.equal(fmtBytes(0), '0 B');
  assert.equal(fmtBytes(512), '512 B');
  assert.equal(fmtBytes(1536), '1.5 KB');
  assert.equal(fmtBytes(10 * MB), '10.0 MB');
  assert.equal(fmtBytes(NaN), 'unknown size');
});

test('importFileProblem: wrong extension, empty and oversize are friendly and lossless', () => {
  const wrong = importFileProblem({ name: 'photo.png', size: 100 }, 5 * MB, ['.json'], 'vault file');
  assert.match(wrong, /not a \.json file/);
  assert.match(wrong, /Nothing was changed/);
  const empty = importFileProblem({ name: 'vault.json', size: 0 }, 5 * MB, ['.json'], 'vault file');
  assert.match(empty, /is empty \(0 B\)/);
  const big = importFileProblem({ name: 'backup.json', size: 12 * MB }, 10 * MB, ['.json'], 'backup');
  assert.match(big, /12\.0 MB, over the 10\.0 MB limit/);
  assert.match(big, /Nothing was changed/);
  assert.equal(importFileProblem({ name: 'VAULT.JSON', size: 10 }, 5 * MB, ['.json'], 'vault file'), null);
  assert.equal(importFileProblem({ name: 'chat.md', size: 10 }, 3 * MB, ['.txt', '.md', '.json'], 'chat export'), null);
  assert.match(importFileProblem(null, 5 * MB, ['.json'], 'vault file'), /No file was chosen/);
});

test('parseImportJSON: BOM tolerated, empty/invalid JSON explained, valid data returned', () => {
  assert.deepEqual(parseImportJSON('﻿{"a":1}', 'backup').data, { a: 1 });
  assert.deepEqual(parseImportJSON(' [1,2] ', 'vault file').data, [1, 2]);
  assert.match(parseImportJSON('   ', 'backup').error, /is empty/);
  assert.match(parseImportJSON('', 'backup').error, /nothing was changed/i);
  const bad = parseImportJSON('{"profiles": [}', 'backup');
  assert.match(bad.error, /not valid JSON/);
  assert.match(bad.error, /missing comma or bracket/);
  assert.match(bad.error, /Nothing was changed/);
  assert.match(parseImportJSON('not json at all', 'prompt pack').error, /not valid JSON/);
});

function handlerBlock(marker, nextMarker) {
  const a = html.indexOf(marker);
  assert.ok(a > 0, marker + ' present');
  const b = nextMarker ? html.indexOf(nextMarker, a) : a + 9000;
  assert.ok(b > a, 'block end found for ' + marker);
  return html.slice(a, b);
}

test('every import reads through the shared guards and reports inline status', () => {
  const cases = [
    ['chat', handlerBlock('$("vChatImport").onchange', '$("vImportBtn")'), 'vaultStatus'],
    ['vault', handlerBlock('$("vImport").onchange', '/* ---------- prompt'), 'vaultStatus'],
    ['pack', handlerBlock('$("packImport").onchange', '/* ---------- global search'), 'packStatus'],
    ['backup', handlerBlock('$("backupImport").onchange', '/* ---------- PIN lock'), 'backupStatus'],
  ];
  for (const [name, block, status] of cases) {
    assert.match(block, /readImportFile\(/, name + ': size/extension/empty guard');
    assert.match(block, new RegExp('importFail\\("' + status + '"'), name + ': persistent error status');
    assert.match(block, /setBusy\(btn,true\)/, name + ': busy state while reading');
    assert.match(block, /finally\{setBusy\(btn,false\)\}/, name + ': busy state always cleared');
    assert.match(block, /btn\.focus\(\)/, name + ': focus returns to the import button on error');
  }
  for (const id of ['vaultStatus', 'packStatus', 'backupStatus'])
    assert.match(html, new RegExp('id="' + id + '" aria-live="polite"'), id + ' is a live region');
});

test('vault import: wrong-schema hints, empty-vault refusal, confirm before replace', () => {
  const block = handlerBlock('$("vImport").onchange', '/* ---------- prompt');
  assert.match(block, /looks like a full backup/);
  assert.match(block, /looks like a prompt pack/);
  assert.match(block, /contains no briefs, so importing it would empty your vault/);
  assert.match(block, /None of the .* item\(s\) in that file look like saved briefs/);
  assert.match(block, /confirm\(\s*\n?\s*"Replace your "/);
  // Validation happens before the only write.
  assert.ok(block.indexOf('vaultNormalize(data)') < block.indexOf('vStore(incoming)'));
});

test('pack import: schema versions distinguished, no-valid-items reports counts', () => {
  const block = handlerBlock('$("packImport").onchange', '/* ---------- global search');
  assert.match(block, /newer than this app understands \(version 1\)/);
  assert.match(block, /missing a valid schemaVersion \(expected 1\)/);
  assert.match(block, /No usable items in that pack/);
  assert.ok(block.indexOf('packNormalizeItem(x)') < block.indexOf('librarySave('));
});

test('backup import: precompute, always-confirm summary, rollback on write failure', () => {
  const block = handlerBlock('$("backupImport").onchange', '/* ---------- PIN lock');
  assert.match(block, /newer than this app understands \(version 4\)/);
  assert.match(block, /contains no usable profiles/);
  assert.match(block, /duplicate ids would break switching/);
  assert.match(block, /if\(!confirm\("Replace everything on this device/);
  assert.match(block, /snapshot\.forEach/); // rollback restores prior keys
  assert.match(block, /your previous data was restored, nothing was changed/);
  // All sanitising precedes the confirm, which precedes any mutation.
  assert.ok(block.indexOf('const newProfiles=') < block.indexOf('if(!confirm('));
  assert.ok(block.indexOf('if(!confirm(') < block.indexOf('profiles=newProfiles'));
});

test('chat import: overwrite confirm and 60k truncation are never silent', () => {
  const block = handlerBlock('$("vChatImport").onchange', '$("vImportBtn")');
  assert.match(block, /Replace the text already in the Vault box/);
  assert.match(block, /Only the first 60,000 characters were kept/);
  assert.match(block, /No messages were found in that JSON/);
});

test('export: empty vault is refused with a hint instead of downloading []', () => {
  const block = handlerBlock('$("vExport").onclick', 'function downloadText');
  assert.match(block, /No saved briefs to export yet/);
  assert.match(html, /setTimeout\(\(\)=>URL\.revokeObjectURL\(a\.href\),400\)/);
});

test('empty states offer a clear action; motion and a11y polish pinned', () => {
  for (const id of ['vaultEmptyClear', 'libEmptyClear', 'globalEmptyClear'])
    assert.ok(html.includes('id="' + id + '"'), id + ' present');
  assert.match(html, /body\.settled \.card/); // stagger once, not per keystroke
  assert.match(html, /classList\.add\("settled"\)/);
  assert.ok(!html.includes('behavior:"smooth"'), 'smooth scroll respects reduced-motion');
  assert.match(html, /scrollBehavior\(\)/);
  assert.match(html, /<noscript><style>\.reveal\{opacity:1/);
  assert.match(html, /id="srAlert" role="alert"/);
  assert.match(html, /aria-describedby="profileResultCount"/);
  assert.match(html, /id="drawer"[^>]*\binert\b/);
  assert.match(html, /scroll-margin-top:78px/);
  // No ACCOUNT password inputs, ever. The only password-type fields are
  // the three app-PIN boxes, masked properly in every browser (the old
  // -webkit-text-security trick left the PIN visible in Firefox).
  const pwInputs = [...html.matchAll(/<input[^>]*type="password"[^>]*>/g)]
    .map((m) => m[0]);
  assert.equal(pwInputs.length, 3, 'only the three PIN inputs are password-type');
  for (const tag of pwInputs) {
    assert.match(tag, /id="pin(?:New|Confirm|Entry)"/, tag);
    assert.match(tag, /autocomplete="off"/, tag);
  }
});

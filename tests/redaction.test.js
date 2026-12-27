'use strict';
/*
 * Context Vault secret redaction — wider coverage on the shipped web
 * copy (Electron ships the identical block; parity is pinned in
 * tests/vault-brief-parity.test.js, Android's regexes are checked
 * statically there too).
 *
 * Redaction is a best-effort safety net for *obvious* secret shapes,
 * not a guarantee — the docs say so and these tests deliberately do
 * not pin down the shapes it cannot catch (an unusual format slipping
 * through is a documented limit, not desired behaviour to freeze).
 * All secret-looking strings are synthetic fixtures.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadVault } = require('./vault-extract.js');

const { makeBrief, extractBrief, redactVaultSecrets } = loadVault('index.html');

const FAKE_PW = 'hunter2' + 'secretvalue';
const FAKE_SK = 'sk-' + '1234567890abcdefghijklmnopqrstuv';

test('redaction: several secrets on one line are all masked', () => {
  const out = redactVaultSecrets(
    'password: ' + FAKE_PW + ' and api_key=' + FAKE_SK + ' plus Bearer ' + 'Z'.repeat(20));
  assert.ok(!out.includes(FAKE_PW));
  assert.ok(!out.includes(FAKE_SK));
  assert.ok(!out.includes('Z'.repeat(20)));
  assert.equal((out.match(/\[REDACTED\]/g) || []).length, 3);
});

test('redaction: label spellings and cases (passwd/pwd/API Key/Auth-Token)', () => {
  for (const label of ['password', 'PASSWORD', 'passwd', 'pwd', 'api_key', 'api-key',
    'API Key', 'access_token', 'access token', 'auth-token', 'secret']) {
    const out = redactVaultSecrets(label + ': ' + FAKE_PW);
    assert.ok(!out.includes(FAKE_PW), label);
    assert.match(out, /\[REDACTED\]/, label);
  }
  // Equals sign and tight spacing work too.
  assert.ok(!redactVaultSecrets('password=' + FAKE_PW).includes(FAKE_PW));
  assert.ok(!redactVaultSecrets('password :  ' + FAKE_PW).includes(FAKE_PW));
});

test('redaction: bearer tokens in any case, label word preserved', () => {
  assert.equal(redactVaultSecrets('bearer ' + 'a'.repeat(16)), 'bearer [REDACTED]');
  assert.equal(redactVaultSecrets('BEARER ' + 'a'.repeat(16)), 'BEARER [REDACTED]');
  assert.equal(redactVaultSecrets('Authorization: Bearer ' + 'a'.repeat(16) + ' done'),
    'Authorization: Bearer [REDACTED] done');
});

test('redaction: secrets in quotes, parentheses and at line ends', () => {
  for (const input of [
    'the key is "' + FAKE_SK + '" ok',
    '(' + FAKE_SK + ')',
    'token at end ' + FAKE_SK,
    FAKE_SK + ' at start',
    'password: "' + FAKE_PW + '"',
  ]) {
    const out = redactVaultSecrets(input);
    assert.ok(!out.includes(FAKE_SK), input.slice(0, 24));
    assert.ok(!out.includes(FAKE_PW), input.slice(0, 24));
  }
});

test('redaction: provider shapes with underscores/hyphens inside the token', () => {
  const shapes = [
    'sk-' + 'ab_cd-ef'.repeat(4),
    'github_pat_' + 'Ab1_'.repeat(8),
    'AIza' + 'x-y_z'.repeat(6),
    'xoxp-' + '1234-5678-90ab',
    'ghs_' + 'Q'.repeat(24),
    'ghu_' + 'Q'.repeat(24),
    'ghr_' + 'Q'.repeat(24),
  ];
  for (const shape of shapes) {
    assert.equal(redactVaultSecrets('x ' + shape + ' y'), 'x [REDACTED] y', shape.slice(0, 10));
  }
});

test('redaction: a secret never reaches any brief section or the full context', () => {
  const brief = makeBrief([
    'Goal: Rotate ' + FAKE_SK + ' before Friday',
    'Decision: staging password: ' + FAKE_PW + ' must change',
    'Next: revoke Bearer ' + 'B'.repeat(20) + ' in the dashboard',
    'Blocked: waiting on api_key=' + FAKE_SK,
    'Open question: who owns secret: ' + FAKE_PW + '?',
    'Docs https://example.com/callback?api_key=' + FAKE_PW,
    'Random context line with ghp_' + 'C'.repeat(24) + ' inside',
  ].join('\n'), '');
  assert.ok(!brief.includes(FAKE_PW));
  assert.ok(!brief.includes(FAKE_SK));
  assert.ok(!brief.includes('B'.repeat(20)));
  assert.ok(!brief.includes('C'.repeat(24)));
  // The surrounding meaning survives — the brief is still useful.
  assert.match(brief, /Rotate \[REDACTED\] before Friday/);
  assert.match(brief, /must change/);
  const extracted = extractBrief('Goal: Rotate ' + FAKE_SK + ' today');
  assert.ok(!JSON.stringify(extracted).includes(FAKE_SK));
});

test('redaction: ordinary prose about passwords/tokens/keys is untouched', () => {
  for (const prose of [
    'We decided to use a password manager for the team',
    'The password reset email needs a clearer subject line',
    'Design tokens live in src/theme.js for the matte theme',
    'Keyboard shortcuts: press the key after the macro combo',
    'Secretary notes from the meeting are in docs/notes.md',
  ]) {
    assert.equal(redactVaultSecrets(prose), prose);
  }
});

test('redaction: idempotent and safe on non-string input', () => {
  const once = redactVaultSecrets('password: ' + FAKE_PW + ' ' + FAKE_SK);
  assert.equal(redactVaultSecrets(once), once);
  assert.equal(redactVaultSecrets(null), '');
  assert.equal(redactVaultSecrets(undefined), '');
  assert.equal(redactVaultSecrets(''), '');
  assert.equal(redactVaultSecrets(42), '42');
});

test('redaction: already-redacted briefs stay stable when re-briefed', () => {
  // Pasting a brief back into the vault (account hopping twice) must
  // not resurrect or mangle the [REDACTED] markers.
  const first = makeBrief('Goal: Ship it\npassword: ' + FAKE_PW, 'Muse');
  const second = makeBrief(first, 'ChatGPT');
  assert.ok(!second.includes(FAKE_PW));
  assert.match(second, /\[REDACTED\]/);
});

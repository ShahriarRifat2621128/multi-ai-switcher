'use strict';
/*
 * Prompt packs — import/export schema validation (reference spec + tests).
 *
 * Standalone:  node --test tests/prompt-pack-schema.test.js
 * No dependencies, no network, deterministic, local-only. Does NOT import
 * index.html / the Electron renderer: the block between REFERENCE
 * IMPLEMENTATION markers is plain browser-compatible JS meant to be copied
 * into the web/Electron builds when prompt-pack import lands there (Android
 * ports the same rules to Kotlin). A pack is a user-supplied JSON file, so
 * validation is strict about types and sizes, rejects anything that looks
 * like a secret, and treats unknown fields as warnings (forward compatible)
 * rather than errors.
 *
 * Schema v1:
 * {
 *   "schemaVersion": 1,
 *   "name": "Study pack",                 // 1-80 chars
 *   "description": "optional",            // <= 300 chars
 *   "author": "optional",                 // <= 80 chars
 *   "prompts": [                          // 1-200 items
 *     { "id": "explain-simply",           // slug, unique in the pack
 *       "title": "Explain simply",        // 1-120 chars
 *       "body": "Explain {{topic}} ...",  // 1-8000 chars, {{placeholders}}
 *       "kind": "prompt",                 // prompt | snippet | macro
 *       "tags": ["study"] }               // <= 10, each <= 32 chars
 *   ]
 * }
 * Placeholders use {{name}} with name = [A-Za-z][A-Za-z0-9_]*. Macros are
 * prompts whose body is meant to be expanded with the placeholder values
 * filled in; validation is identical, only the UI treats them differently.
 */

// ================= REFERENCE IMPLEMENTATION — COPY FROM HERE =================

const PROMPT_PACK_LIMITS = {
  schemaVersion: 1,
  nameChars: 80,
  descriptionChars: 300,
  authorChars: 80,
  maxPrompts: 200,
  titleChars: 120,
  bodyChars: 8000,
  maxTags: 10,
  tagChars: 32,
  kinds: ['prompt', 'snippet', 'macro'],
};

const PROMPT_PACK_SECRET_RE =
  /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,})\b|\b(?:password|passwd|pwd|api[_ -]?key|access[_ -]?token|auth[_ -]?token|secret)\s*[:=]\s*\S+/i;

/** Unique {{placeholder}} names in order of first appearance. */
function extractPlaceholders(body) {
  const names = [];
  const seen = new Set();
  for (const m of String(body == null ? '' : body).matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g)) {
    if (!seen.has(m[1])) { seen.add(m[1]); names.push(m[1]); }
  }
  return names;
}

/**
 * validatePromptPack(pack) -> { ok, errors: [{path, message}],
 *                               warnings: [{path, message}] }
 * Never throws, whatever JSON (or non-JSON value) it is handed.
 */
function validatePromptPack(pack) {
  const errors = [];
  const warnings = [];
  const err = (path, message) => errors.push({ path, message });
  const warn = (path, message) => warnings.push({ path, message });
  const L = PROMPT_PACK_LIMITS;

  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
    err('', 'pack must be a JSON object');
    return { ok: false, errors, warnings };
  }
  const knownTop = new Set(['schemaVersion', 'name', 'description', 'author', 'prompts']);
  Object.keys(pack).forEach((k) => {
    if (!knownTop.has(k)) warn(k, 'unknown field (ignored on import)');
  });

  if (pack.schemaVersion !== L.schemaVersion) {
    err('schemaVersion', 'must be ' + L.schemaVersion +
      (typeof pack.schemaVersion === 'number' && pack.schemaVersion > L.schemaVersion
        ? ' (this pack needs a newer app version)' : ''));
  }
  const checkText = (path, value, max, required) => {
    if (value == null || value === '') {
      if (required) err(path, 'is required');
      return;
    }
    if (typeof value !== 'string') { err(path, 'must be a string'); return; }
    if (!value.trim()) { if (required) err(path, 'must not be blank'); return; }
    if (value.length > max) err(path, 'must be at most ' + max + ' characters');
  };
  checkText('name', pack.name, L.nameChars, true);
  checkText('description', pack.description, L.descriptionChars, false);
  checkText('author', pack.author, L.authorChars, false);
  if (typeof pack.description === 'string' && PROMPT_PACK_SECRET_RE.test(pack.description)) {
    err('description', 'looks like it contains a secret — remove it before sharing');
  }

  if (!Array.isArray(pack.prompts)) {
    err('prompts', 'must be an array');
    return { ok: errors.length === 0, errors, warnings };
  }
  if (pack.prompts.length === 0) err('prompts', 'must contain at least one prompt');
  if (pack.prompts.length > L.maxPrompts) {
    err('prompts', 'must contain at most ' + L.maxPrompts + ' prompts');
  }

  const knownItem = new Set(['id', 'title', 'body', 'kind', 'tags']);
  const seenIds = new Set();
  pack.prompts.forEach((item, i) => {
    const base = 'prompts[' + i + ']';
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      err(base, 'must be an object');
      return;
    }
    Object.keys(item).forEach((k) => {
      if (!knownItem.has(k)) warn(base + '.' + k, 'unknown field (ignored on import)');
    });
    if (typeof item.id !== 'string' || !/^[a-z0-9][a-z0-9-_]{0,63}$/.test(item.id)) {
      err(base + '.id', 'must be a slug: lowercase letters, digits, - or _, max 64 chars');
    } else if (seenIds.has(item.id)) {
      err(base + '.id', 'duplicate id "' + item.id + '" in this pack');
    } else {
      seenIds.add(item.id);
    }
    checkText(base + '.title', item.title, L.titleChars, true);
    checkText(base + '.body', item.body, L.bodyChars, true);
    if (item.kind != null && !L.kinds.includes(item.kind)) {
      err(base + '.kind', 'must be one of: ' + L.kinds.join(', '));
    }
    if (item.tags != null) {
      if (!Array.isArray(item.tags)) {
        err(base + '.tags', 'must be an array of strings');
      } else {
        if (item.tags.length > L.maxTags) {
          err(base + '.tags', 'must contain at most ' + L.maxTags + ' tags');
        }
        item.tags.forEach((tag, j) => {
          if (typeof tag !== 'string' || !tag.trim() || tag.length > L.tagChars) {
            err(base + '.tags[' + j + ']', 'must be a non-blank string of at most ' + L.tagChars + ' chars');
          }
        });
      }
    }
    if (typeof item.body === 'string' && item.body) {
      if (PROMPT_PACK_SECRET_RE.test(item.body)) {
        err(base + '.body', 'looks like it contains a secret — remove it before sharing');
      }
      const opens = (item.body.match(/\{\{/g) || []).length;
      const closes = (item.body.match(/\}\}/g) || []).length;
      const valid = (item.body.match(/\{\{\s*[A-Za-z][A-Za-z0-9_]*\s*\}\}/g) || []).length;
      if (opens !== closes || opens !== valid) {
        err(base + '.body',
          'placeholders must look like {{name}} (letters/digits/underscore, starting with a letter)');
      }
    }
  });

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * normalizePromptPack(pack) -> cleaned copy with only known fields:
 * trimmed strings, kind defaulted to "prompt", tags lowercased/deduped.
 * Defensive: returns null for non-object input; call validatePromptPack
 * first and only import when ok.
 */
function normalizePromptPack(pack) {
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return null;
  const trim = (v) => (typeof v === 'string' ? v.trim() : v);
  return {
    schemaVersion: PROMPT_PACK_LIMITS.schemaVersion,
    name: trim(pack.name) || '',
    description: trim(pack.description) || '',
    author: trim(pack.author) || '',
    prompts: (Array.isArray(pack.prompts) ? pack.prompts : [])
      .filter((p) => p && typeof p === 'object' && !Array.isArray(p))
      .map((p) => ({
        id: trim(p.id) || '',
        title: trim(p.title) || '',
        body: typeof p.body === 'string' ? p.body.trim() : '',
        kind: PROMPT_PACK_LIMITS.kinds.includes(p.kind) ? p.kind : 'prompt',
        tags: [...new Set((Array.isArray(p.tags) ? p.tags : [])
          .filter((t) => typeof t === 'string')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean))],
        placeholders: extractPlaceholders(p.body),
      })),
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { validatePromptPack, normalizePromptPack, extractPlaceholders, PROMPT_PACK_LIMITS };
}
// ================= REFERENCE IMPLEMENTATION — COPY TO HERE =================

// ============================== TESTS ==============================
const test = require('node:test');
const assert = require('node:assert/strict');

const FAKE_KEY = 'sk-' + '1234567890abcdefghijklmnopqrstuv'; // synthetic fixture only

function validPack() {
  return {
    schemaVersion: 1,
    name: 'Study pack',
    description: 'Prompts for exam revision',
    author: 'Rifat',
    prompts: [
      { id: 'explain-simply', title: 'Explain simply',
        body: 'Explain {{topic}} like I am new to it, then quiz me on {{topic}}.',
        kind: 'prompt', tags: ['study', 'exam'] },
      { id: 'sign-off', title: 'Polite sign-off', body: 'Thanks for your time,\nRifat',
        kind: 'snippet', tags: ['writing'] },
      { id: 'daily-plan', title: 'Daily plan macro',
        body: 'Plan my {{day}}: {{tasks}} first, then revision.',
        kind: 'macro', tags: [] },
    ],
  };
}
const paths = (list) => list.map((e) => e.path);

test('valid pack passes with no errors or warnings', () => {
  const r = validatePromptPack(validPack());
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('non-object input is one clean error, never a throw', () => {
  for (const bad of [null, undefined, 42, 'pack', [], true]) {
    const r = validatePromptPack(bad);
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 1);
  }
});

test('schemaVersion: missing, wrong type and future versions are errors', () => {
  const missing = validPack(); delete missing.schemaVersion;
  assert.ok(paths(validatePromptPack(missing).errors).includes('schemaVersion'));
  const future = validPack(); future.schemaVersion = 2;
  const r = validatePromptPack(future);
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /newer app version/);
  const str = validPack(); str.schemaVersion = '1';
  assert.equal(validatePromptPack(str).ok, false);
});

test('name/title/body: required, blank and over-length are errors', () => {
  const p = validPack();
  p.name = '   ';
  p.prompts[0].title = '';
  p.prompts[1].body = 'x'.repeat(PROMPT_PACK_LIMITS.bodyChars + 1);
  const r = validatePromptPack(p);
  assert.equal(r.ok, false);
  assert.ok(paths(r.errors).includes('name'));
  assert.ok(paths(r.errors).includes('prompts[0].title'));
  assert.ok(paths(r.errors).includes('prompts[1].body'));
});

test('prompts: must be a non-empty array within the cap', () => {
  const none = validPack(); none.prompts = [];
  assert.ok(paths(validatePromptPack(none).errors).includes('prompts'));
  const notArray = validPack(); notArray.prompts = {};
  assert.ok(paths(validatePromptPack(notArray).errors).includes('prompts'));
  const many = validPack();
  many.prompts = Array.from({ length: PROMPT_PACK_LIMITS.maxPrompts + 1 }, (_, i) => (
    { id: 'p' + i, title: 'T' + i, body: 'Body ' + i }));
  assert.ok(paths(validatePromptPack(many).errors).includes('prompts'));
});

test('ids: slug shape enforced and duplicates rejected', () => {
  const p = validPack();
  p.prompts[0].id = 'Explain Simply!';
  p.prompts[1].id = 'daily-plan'; // duplicates prompts[2]
  const r = validatePromptPack(p);
  assert.ok(paths(r.errors).includes('prompts[0].id'));
  assert.ok(paths(r.errors).includes('prompts[2].id'));
  assert.match(r.errors.find((e) => e.path === 'prompts[2].id').message, /duplicate/);
});

test('kind: only prompt/snippet/macro, omitted is fine', () => {
  const p = validPack();
  p.prompts[0].kind = 'script';
  delete p.prompts[1].kind;
  const r = validatePromptPack(p);
  assert.deepEqual(paths(r.errors), ['prompts[0].kind']);
});

test('tags: array of short non-blank strings, capped', () => {
  const p = validPack();
  p.prompts[0].tags = 'study';
  p.prompts[1].tags = Array.from({ length: 11 }, (_, i) => 't' + i);
  p.prompts[2].tags = ['ok', '  ', 'x'.repeat(33)];
  const r = validatePromptPack(p);
  const got = paths(r.errors);
  assert.ok(got.includes('prompts[0].tags'));
  assert.ok(got.includes('prompts[1].tags'));
  assert.ok(got.includes('prompts[2].tags[1]'));
  assert.ok(got.includes('prompts[2].tags[2]'));
});

test('placeholders: balanced {{name}} only', () => {
  const cases = [
    ['Explain {{topic}}', true],
    ['Explain {{ topic }} and {{topic_2}}', true],
    ['Explain {{topic}', false],
    ['Explain topic}}', false],
    ['Explain {{1topic}}', false],
    ['Explain {{}}', false],
    ['Explain {{my topic}}', false],
    ['No placeholders at all', true],
  ];
  for (const [body, ok] of cases) {
    const p = validPack();
    p.prompts = [{ id: 'a', title: 'A', body }];
    assert.equal(validatePromptPack(p).ok, ok, body);
  }
});

test('extractPlaceholders: unique, first-appearance order, tolerant input', () => {
  assert.deepEqual(
    extractPlaceholders('{{day}} then {{tasks}} then {{day}} and {{ name }}'),
    ['day', 'tasks', 'name']);
  assert.deepEqual(extractPlaceholders(null), []);
  assert.deepEqual(extractPlaceholders('plain text'), []);
});

test('secrets in a body or description are rejected, never echoed back', () => {
  const p = validPack();
  p.prompts[0].body = 'Use this key: ' + FAKE_KEY;
  p.description = 'password: ' + 'hunter2secretvalue';
  const r = validatePromptPack(p);
  assert.equal(r.ok, false);
  assert.ok(paths(r.errors).includes('prompts[0].body'));
  assert.ok(paths(r.errors).includes('description'));
  assert.ok(!JSON.stringify(r).includes(FAKE_KEY));
});

test('unknown fields warn but do not block import (forward compatible)', () => {
  const p = validPack();
  p.futureField = { anything: true };
  p.prompts[0].rating = 5;
  const r = validatePromptPack(p);
  assert.equal(r.ok, true);
  assert.deepEqual(paths(r.warnings).sort(), ['futureField', 'prompts[0].rating']);
});

test('normalize: trims, defaults kind, dedupes tags, derives placeholders, drops unknown fields', () => {
  const p = validPack();
  p.name = '  Study pack  ';
  p.extra = 'drop me';
  delete p.prompts[0].kind;
  p.prompts[0].tags = ['Study', ' study ', 'EXAM', ''];
  const n = normalizePromptPack(p);
  assert.equal(n.name, 'Study pack');
  assert.equal('extra' in n, false);
  assert.equal(n.prompts[0].kind, 'prompt');
  assert.deepEqual(n.prompts[0].tags, ['study', 'exam']);
  assert.deepEqual(n.prompts[0].placeholders, ['topic']);
  assert.deepEqual(n.prompts[2].placeholders, ['day', 'tasks']);
  assert.equal(normalizePromptPack(null), null);
  assert.deepEqual(normalizePromptPack({ prompts: 'nope' }).prompts, []);
});

test('round-trip: a normalized valid pack still validates', () => {
  const n = normalizePromptPack(validPack());
  // placeholders is a derived field: unknown to the schema, warning only.
  const r = validatePromptPack(n);
  assert.equal(r.ok, true);
  assert.ok(r.warnings.every((w) => w.path.endsWith('.placeholders')));
});

test('bangla pack content validates and normalizes unchanged', () => {
  const p = {
    schemaVersion: 1, name: 'পড়াশোনা প্যাক',
    prompts: [{ id: 'bujhao', title: 'সহজ করে বুঝাও',
      body: '{{topic}} সহজ বাংলায় বুঝিয়ে দাও, তারপর ৩টা প্রশ্ন করো।',
      kind: 'prompt', tags: ['পড়াশোনা'] }],
  };
  assert.equal(validatePromptPack(p).ok, true);
  assert.equal(normalizePromptPack(p).prompts[0].title, 'সহজ করে বুঝাও');
});

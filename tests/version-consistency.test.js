'use strict';
/*
 * Unified version check: every platform ships as 1.3.0.
 *
 * Sources of truth checked here:
 *  - Desktop: electron/package.json "version" (electron-builder stamps
 *    it into the installer/zip/dmg/AppImage names and the app itself).
 *  - Android: android/app/build.gradle versionName (+ a positive
 *    versionCode, which must increase every store/sideload release).
 *  - Web: index.html carries the version in its APP_VERSION constant,
 *    app-version meta tag and version badge/footer (the web build is
 *    the tagged index.html itself, deployed to GitHub Pages / zipped
 *    by the release workflow). Every embedded copy must agree.
 *  - Docs: README.md, RELEASE_NOTES.md and the docs/ guides (incl.
 *    docs/RELEASE_CHECKLIST.md) must name 1.3.0 as the
 *    current version and keep the honest limits (unsigned builds,
 *    Google sign-in may be blocked in embedded browsers, CI/device
 *    verification pending) next to it — a version bump must not
 *    quietly drop those warnings.
 *
 * To release a new version: bump EXPECTED here, electron/package.json
 * and android versionName/versionCode together, and update the docs.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');

const EXPECTED = '1.3.0';

test('version: desktop (electron/package.json) is ' + EXPECTED, () => {
  const pkg = JSON.parse(readRepo('electron/package.json'));
  assert.equal(pkg.version, EXPECTED,
    'electron/package.json version must match the unified release version');
});

test('version: Android versionName is ' + EXPECTED + ' with a positive versionCode', () => {
  const gradle = readRepo('android/app/build.gradle');
  const name = gradle.match(/versionName\s+['"]([^'"]+)['"]/);
  assert.ok(name, 'versionName present in android/app/build.gradle');
  assert.equal(name[1], EXPECTED,
    'Android versionName must match the unified release version');
  const code = gradle.match(/versionCode\s+(\d+)/);
  assert.ok(code, 'versionCode present in android/app/build.gradle');
  assert.ok(Number(code[1]) >= 1, 'versionCode must be a positive integer');
});

test('version: web build carries no disagreeing embedded version', () => {
  const html = readRepo('index.html');
  const constants = [...html.matchAll(
    /(?:APP_VERSION|appVersion)\s*[:=]\s*['"](\d+\.\d+\.\d+)['"]/g)].map((m) => m[1]);
  const footer = [...html.matchAll(/>v(\d+\.\d+\.\d+)</g)].map((m) => m[1]);
  const meta = [...html.matchAll(
    /<meta[^>]+name=["'](?:app-)?version["'][^>]+content=["'](\d+\.\d+\.\d+)["']/gi)].map((m) => m[1]);
  for (const found of [...constants, ...footer, ...meta]) {
    assert.equal(found, EXPECTED, 'embedded web version must match the release');
  }
  if (!constants.length && !footer.length && !meta.length) {
    // No embedded version: the README must say the web build ships
    // from the same release tag instead of implying a separate version.
    assert.match(readRepo('README.md'), /web[^\n]*same[^\n]*tag|same[^\n]*tag[^\n]*web/i,
      'README must state the web build ships from the same release tag');
  }
});

test('version: README, RELEASE_NOTES and docs name ' + EXPECTED + ' as current', () => {
  for (const file of ['README.md', 'RELEASE_NOTES.md', 'docs/USER_GUIDE.md',
    'docs/FAQ.md', 'docs/ACCESSIBILITY.md', 'docs/PERFORMANCE.md',
    'docs/RELEASE_CHECKLIST.md']) {
    const text = readRepo(file);
    assert.ok(text.includes(EXPECTED), file + ' must mention ' + EXPECTED);
    assert.ok(!/version numbers currently disagree/i.test(text),
      file + ' still claims platform versions disagree');
    assert.ok(!/new in the next release/i.test(text),
      file + ' still frames current features as a future release');
  }
});

test('version: honest limits stay next to the version in README and RELEASE_NOTES', () => {
  for (const file of ['README.md', 'RELEASE_NOTES.md']) {
    const text = readRepo(file);
    assert.match(text, /unsigned/i, file + ': unsigned-build warning missing');
    assert.match(text, /Google sign-in[^\n]*(block|may|embedded)|embedded[^\n]*Google/i,
      file + ': Google embedded-browser limit missing');
    assert.match(text, /CI[^\n]*(pending|not yet verified|unverified)|not yet verified[^\n]*CI/i,
      file + ': CI/device verification status missing');
  }
});

'use strict';
/*
 * Security audit wave: official-host allowlists (Electron runtime +
 * Android/web static parity), secret redaction/detection shapes, PIN
 * handling, import sanitisation, backup secret exclusion, version
 * consistency beyond the release sources, and a no-hardcoded-secrets
 * scan of the shipped tree.
 *
 * Static checks are labelled as such: they pin source contracts for the
 * web/Android builds, which have no Node-callable validator here. They
 * do NOT prove browser/device runtime behaviour.
 * All secret-looking strings are synthetic fixtures.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, readRepo, loadVault } = require('./vault-extract.js');
const main = require('../electron/main.js');

const FAKE = 'hunter2' + 'secretvalue';
const KT = 'android/app/src/main/java/com/shahriarrifat/multiaiswitcher/';

// ---------------------------------------------------------------- allowlist
test('allowlist (Electron): official + IdP hosts and subdomains pass', () => {
  for (const [svc, url] of [
    ['Muse', 'https://muse.ai/chat'],
    ['Muse', 'https://www.muse.ai/'],
    ['Muse', 'https://accounts.meta.com/login'],
    ['Muse', 'https://accounts.google.com/signin'],
    ['Muse', 'https://m.facebook.com/login'],
    ['Muse', 'https://facebook.com/login'],
    ['Muse', 'https://www.instagram.com/accounts/login/'],
    ['Muse', 'https://accounts.meta.com/login'],
    ['ChatGPT', 'https://chatgpt.com/'],
    ['ChatGPT', 'https://auth.openai.com/authorize'],
    ['ChatGPT', 'https://login.microsoftonline.com/'],
    ['ChatGPT', 'https://login.live.com/'],
    ['ChatGPT', 'https://auth0.openai.com/authorize'],
    ['Claude', 'https://claude.ai/new'],
    ['Claude', 'https://appleid.apple.com/auth'],
    ['Gemini', 'https://gemini.google.com/app'],
    ['Gemini', 'https://myaccount.google.com/'],
  ]) assert.equal(main.isAllowedUrl(svc, url), true, svc + ' ' + url);
});

test('allowlist (Electron): look-alikes, downgrade, creds, ports rejected', () => {
  for (const [svc, url] of [
    ['Muse', 'https://muse.ai.evil.example/'],   // suffix trick
    ['Muse', 'https://evil-muse.ai/'],             // prefix trick
    ['Muse', 'https://notmuse.ai/'],
    ['Muse', 'https://muse.ai@evil.example/'],    // userinfo trick
    ['Muse', 'https://user:pass@muse.ai/'],        // embedded credentials
    ['Muse', 'https://muse.ai:8443/'],            // non-standard port
    ['Muse', 'http://muse.ai/'],                   // downgrade
    ['Muse', 'javascript:alert(1)'],
    ['Muse', 'data:text/html,hi'],
    ['Muse', 'file:///etc/passwd'],
    ['Muse', 'https://muse.ai./'],                // trailing dot: not exact
    ['Muse', 'not a url'],
    ['Muse', ''],
    ['Claude', 'https://chatgpt.com/'],             // per-service isolation
    ['ChatGPT', 'https://claude.ai/'],
    ['Gemini', 'https://www.google.com/'],          // only listed Google hosts
    ['Muse', 'https://facebook.com.evil.example/'],
    ['Muse', 'https://notfacebook.com/'],
    ['ChatGPT', 'https://openai.com.evil.example/'],
    ['Claude', 'https://facebook.com/'],            // IdP hosts are per-service
    ['Gemini', 'https://login.live.com/'],
    ['constructor', 'https://muse.ai/'],           // inherited Object keys
    ['__proto__', 'https://muse.ai/'],
    ['EvilAI', 'https://muse.ai/'],
  ]) assert.equal(main.isAllowedUrl(svc, url), false, svc + ' ' + url);
  // Every service start URL is itself allowlisted.
  for (const [svc, def] of Object.entries(main.SERVICES)) {
    assert.equal(main.isAllowedUrl(svc, def.url), true, svc + ' start URL');
  }
});

test('allowlist parity (static): Android hosts == Electron hosts, web URLs match', () => {
  const store = readRepo(KT + 'ProfileStore.kt');
  const block = store.slice(store.indexOf('val officialHosts'),
    store.indexOf('fun isAllowedProfileUrl'));
  for (const [svc, def] of Object.entries(main.SERVICES)) {
    for (const host of def.hosts) {
      assert.ok(block.includes('"' + host + '"'),
        'Android allowlist missing ' + svc + ' host ' + host);
    }
    // No extra Android hosts beyond the Electron list for this service:
    // count quoted host-looking strings in the whole block instead.
  }
  const androidHosts = [...block.matchAll(/"([a-z0-9.-]+\.[a-z]{2,})"/g)]
    .map((m) => m[1]).sort();
  const electronHosts = Object.values(main.SERVICES)
    .flatMap((d) => d.hosts).sort();
  assert.deepEqual(androidHosts, electronHosts,
    'Android and Electron official-host allowlists must stay in sync');

  const html = readRepo('index.html');
  for (const def of Object.values(main.SERVICES)) {
    assert.ok(html.includes('url:"' + def.url + '"'),
      'web start URL missing ' + def.url);
  }
  // Web opens profiles only via the SERVICES table, with noopener.
  const opens = [...html.matchAll(/window\.open\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(opens.length >= 1);
  for (const args of opens) {
    assert.match(args, /SERVICES\[p\.svc\]\.url/);
    assert.match(args, /noopener/);
  }
});

test('allowlist enforcement (static): Android WebView + Electron navigation', () => {
  const profile = readRepo(KT + 'ProfileActivity.kt');
  assert.match(profile, /isAllowedProfileUrl\(\s*serviceName, uri\.toString\(\)\s*\)/);
  assert.match(profile, /request\.isForMainFrame/); // subframes not hijacked
  assert.ok(!profile.includes('"https", "http" -> false'),
    'Android must not load any http/https host inside a profile');
  assert.match(profile, /onPageStarted[\s\S]{0,600}isAllowedProfileUrl/,
    'redirect targets re-checked in onPageStarted');
  assert.match(profile, /services\[serviceName\]/,
    'start URL derived from service, not a URL extra');
  assert.ok(!profile.includes('getStringExtra("url")'),
    'no URL extra is trusted');
  assert.match(profile, /savePassword = false/);
  assert.match(profile, /allowFileAccess = false/);
  assert.match(profile, /MIXED_CONTENT_NEVER_ALLOW/);

  const manifest = readRepo('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  for (const m of manifest.matchAll(
    /<activity android:name="\.ProfileActivity\d*" android:exported="(\w+)"/g)) {
    assert.equal(m[1], 'false', 'profile activities stay unexported');
  }

  const electronMain = readRepo('electron/main.js');
  assert.match(electronMain, /will-redirect[\s\S]{0,300}event\.preventDefault\(\);\s*\}\s*\}\);/,
    'redirects block without auto-opening the system browser');
  assert.ok(!/protocol === 'http:'/.test(electronMain),
    'external handoff is https-only');
  assert.match(electronMain, /contextIsolation: true/);
  assert.match(electronMain, /nodeIntegration: false/);
  assert.match(electronMain, /sandbox: true/);
});

// ---------------------------------------------------------------- redaction
test('redaction: token/secret label family incl. prefixed and camelCase', () => {
  const { redactVaultSecrets } = loadVault('index.html');
  for (const label of ['token', 'client_secret', 'my_password', 'authToken',
    'refresh_token', 'id_token', 'private_key', 'cookie', 'session_id',
    'session-token', 'aws_secret_access_key']) {
    const out = redactVaultSecrets(label + ': ' + FAKE);
    assert.ok(!out.includes(FAKE), label);
    assert.match(out, /\[REDACTED\]/, label);
  }
  // Prose that merely resembles a label stays intact.
  for (const prose of ['Design tokens: matte palette', 'Secretary: Jane',
    'tokenizer: bert-base', 'passwords: use a manager for them',
    'The session: morning class moved to noon']) {
    assert.equal(redactVaultSecrets(prose), prose, prose);
  }
});

test('redaction: JWT, PEM block, Basic auth, URL credentials', () => {
  const { redactVaultSecrets } = loadVault('index.html');
  const jwt = 'eyJ' + 'a'.repeat(15) + '.' + 'b'.repeat(15) + '.' + 'c'.repeat(10);
  assert.equal(redactVaultSecrets('jwt ' + jwt + ' end'), 'jwt [REDACTED] end');
  const pem = '-----BEGIN RSA PRIVATE KEY-----\nMII' + FAKE +
    '\n-----END RSA PRIVATE KEY-----';
  assert.ok(!redactVaultSecrets('key:\n' + pem + '\ndone').includes(FAKE));
  assert.ok(!redactVaultSecrets('key:\n' + pem).includes('BEGIN'));
  assert.equal(redactVaultSecrets('Authorization: Basic ' + 'Q'.repeat(24)),
    'Authorization: Basic [REDACTED]');
  assert.equal(
    redactVaultSecrets('postgres://app:' + FAKE + '@db.example.com/x'),
    'postgres://app:[REDACTED]@db.example.com/x');
  // A plain URL without credentials is untouched.
  const plain = 'See https://example.com/path?x=1 for docs';
  assert.equal(redactVaultSecrets(plain), plain);
});

test('secret detection parity (static): same shapes in every copy', () => {
  const shapes = ['PRIVATE KEY', 'eyJ[A-Za-z0-9_-]{10,}', 'Bearer|Basic',
    'client[_ -]?secret', 'refresh[_ -]?token', 'private[_ -]?key',
    'session[_ -]?(?:id|token|cookie)'];
  const copies = {
    'web detection': readRepo('index.html'),
    'electron main pack': readRepo('electron/main.js'),
    // Android keeps ONE definition (Wave3.secretRegex); PromptStore
    // aliases it, so the shapes live in Wave3.kt, not a second copy.
    'android wave3 (prompt store aliases it)': readRepo(KT + 'Wave3.kt'),
    'android vault redact': readRepo(KT + 'MainActivity.kt'),
  };
  for (const [name, src] of Object.entries(copies)) {
    for (const shape of shapes) {
      assert.ok(src.includes(shape), name + ' missing shape ' + shape);
    }
  }
});

// --------------------------------------------------------------------- PIN
test('PIN handling (static): PBKDF2 + crypto salt + cooldown, web and Android', () => {
  const html = readRepo('index.html');
  assert.match(html, /PBKDF2/);
  assert.match(html, /crypto\.getRandomValues\(new Uint8Array\(16\)\)/);
  assert.match(html, /mas_pin_locked_until/);       // wrong-attempt cooldown
  assert.match(html, /legacyPinHash/);              // old hashes upgrade
  assert.ok(!/const salt=uid\(\)\+uid\(\)/.test(html),
    'PIN salt must not come from Math.random-based uid()');
  // PIN fields masked as password inputs; nothing else is.
  const pw = [...html.matchAll(/<input[^>]*type="password"[^>]*>/g)];
  assert.equal(pw.length, 3);
  for (const m of pw) assert.match(m[0], /id="pin(?:New|Confirm|Entry)"/);

  const kt = readRepo(KT + 'MainActivity.kt');
  assert.match(kt, /PBKDF2WithHmacSHA256/);
  assert.match(kt, /SecureRandom\(\)\.nextBytes/);
  assert.match(kt, /MessageDigest\.isEqual/);       // constant-time compare
  assert.match(kt, /pinLockedUntil/);               // cooldown persisted
  assert.match(kt, /\[0-9\]\{4,8\}/);               // bounded PIN length
  assert.match(kt, /removePinDialog/);              // removal needs current PIN
  assert.match(kt, /TYPE_NUMBER_VARIATION_PASSWORD/);
  assert.ok(!/setPinHash\(hash\(pin\)\)/.test(kt),
    'no unsalted fast hash for new PINs');
});

// ------------------------------------------------------- import sanitisation
test('import sanitisation (Electron): pack versions strict, export filters secrets', () => {
  for (const bad of [{ version: 'x' }, { version: 0 }, { schemaVersion: '1' },
    { schemaVersion: 2 }, { version: 99 }]) {
    assert.throws(
      () => main.parsePromptPack({ ...bad, items: [{ title: 't', body: 'b' }] }),
      /prompt pack|newer version/i, JSON.stringify(bad));
  }
  const pack = main.buildPromptPack([
    { title: 'Good', body: 'Explain {{topic}}' },
    { title: 'Bad', body: 'token: ' + FAKE },
    { title: 'client_secret: ' + FAKE, body: 'hello' },
  ]);
  assert.deepEqual(pack.items.map((i) => i.title), ['Good'],
    'secret-shaped items never leave in a shareable pack');
  assert.ok(!JSON.stringify(pack).includes(FAKE));
});

test('import sanitisation (static): web migrate/settings/library hardening', () => {
  const html = readRepo('index.html');
  assert.match(html, /hasOwnProperty\.call\(SERVICES,p\.svc\)/,
    'prototype-key services rejected in migrate');
  assert.match(html, /typeof p\.initial==="string"/,
    'non-string initial cannot crash migrate/startup');
  assert.match(html, /data\.profiles\.slice\(0,200\)/, 'profile import cap');
  assert.match(html, /data\.library\.slice\(0,LIBRARY_MAX_ITEMS\)/);
  assert.ok(!/Object\.assign\(\{\},settings,data\.settings\)/.test(html),
    'raw backup settings are never assigned wholesale');
  assert.match(html, /\["accent","density","confirmClear","sort","fontSize","reminderDays","gestures"\]/,
    'settings import is allowlist-copied');
  // CSP: the web build makes no network calls and imported text has no
  // exfiltration channel.
  assert.match(html, /Content-Security-Policy[^>]*connect-src 'none'/);
  assert.match(html, /Content-Security-Policy[^>]*object-src 'none'/);
  const renderer = readRepo('electron/renderer/index.html');
  assert.match(renderer, /Content-Security-Policy[^>]*connect-src 'none'/);
});

test('import sanitisation (static): Android pack export filters, load hygiene', () => {
  const prompts = readRepo(KT + 'PromptStore.kt');
  const exportBlock = prompts.slice(prompts.indexOf('fun exportPackJson'),
    prompts.indexOf('fun importPackJson'));
  assert.match(exportBlock, /secretRe\.containsMatchIn/,
    'Android pack export drops secret-shaped items');
  const store = readRepo(KT + 'ProfileStore.kt');
  assert.match(store, /it\.service in services && it\.slot in 0 until MAX_PROFILES/,
    'stored profiles filtered to known services/slots on load');
});

// ------------------------------------------------------ backup secret exclusion
test('backup exclusion (Electron): no PIN/cookie/token keys at any depth', () => {
  const backup = main.buildBackup(
    [{ id: 'abc-123', name: 'Main', service: 'Claude', pinHash: FAKE }],
    [{ title: 'B', brief: 'hello', cookie: FAKE }],
    { accent: 'sky', pin: FAKE, session: FAKE },
    [{ id: 'p1', title: 'T', body: 'B', token: FAKE }],
    []);
  const keys = [];
  (function walk(v) {
    if (v && typeof v === 'object') {
      for (const [k, val] of Object.entries(v)) { keys.push(k); walk(val); }
    }
  })(backup);
  for (const banned of ['pin', 'pinHash', 'cookie', 'cookies', 'token',
    'session', 'password', 'secret']) {
    assert.ok(!keys.includes(banned), 'backup must not carry key ' + banned);
  }
  assert.ok(!JSON.stringify(backup).includes(FAKE));

  // Crafted import cannot pollute prototypes or smuggle a PIN in.
  const crafted = JSON.parse('{"kind":"multi-ai-switcher-backup","version":1,' +
    '"profiles":[{"name":"Main","service":"constructor"}],' +
    '"settings":{"__proto__":{"polluted":true},"pinHash":"' + FAKE + '"}}');
  const imported = main.sanitizeBackup(crafted);
  assert.equal({}.polluted, undefined, 'no prototype pollution');
  assert.equal(imported.profiles.length, 0,
    'prototype-key service profile dropped');
  assert.ok(!JSON.stringify(imported).includes(FAKE));
});

test('backup exclusion (static): web/Android export allowlist-copy', () => {
  const html = readRepo('index.html');
  const exportAt = html.indexOf('$("backupExport").onclick');
  const exportBlock = html.slice(exportAt, exportAt + 1600);
  assert.match(exportBlock, /profiles:profiles\.map\(migrate\)\.filter\(Boolean\)/,
    'web backup profiles are allowlist-copied, not raw');
  assert.match(exportBlock, /settings:cleanSettings/);
  assert.ok(!/mas_pin/.test(exportBlock), 'PIN storage keys never exported');

  const store = readRepo(KT + 'ProfileStore.kt');
  const androidExport = store.slice(store.indexOf('fun exportJson'),
    store.indexOf('fun importJson'));
  assert.ok(!/\.put\("(?:pin|pinHash|pinFails|pinLockedUntil|cookie|token)"/i
    .test(androidExport), 'Android backup excludes PIN/cooldown/cookies');
});

// ------------------------------------------------------- version consistency
test('version consistency: docs and renderer carry no stray app version', () => {
  const EXPECTED = '1.4.0';
  const files = ['README.md', 'RELEASE_NOTES.md',
    ...fs.readdirSync(path.join(ROOT, 'docs'))
      .filter((f) => f.endsWith('.md')).map((f) => 'docs/' + f),
    'docs/screenshots/README.md', 'electron/renderer/index.html',
    'electron/renderer/app.js'];
  for (const file of files) {
    const text = readRepo(file);
    for (const m of text.matchAll(/\b(\d+\.\d+\.\d+)\b/g)) {
      // 1.2.3 in VAULT_TEMPLATES is a file-name example, and 1.4.1 in
      // RELEASE_CHECKLIST is a hypothetical next patch — neither is the app.
      if (m[1] === '1.2.3') continue;
      if (text.slice(Math.max(0, m.index - 6), m.index).includes('e.g.')) continue;
      assert.equal(m[1], EXPECTED, file + ' mentions version ' + m[1]);
    }
  }
  // Backup/pack format versions stay pinned per platform.
  assert.match(readRepo('index.html'), /version:4,appVersion:APP_VERSION/);
  assert.match(readRepo('electron/main.js'), /const BACKUP_VERSION = 1;/);
  assert.match(readRepo(KT + 'ProfileStore.kt'), /"backupVersion", 1/);
});

// ------------------------------------------------------- no hardcoded secrets
test('no hardcoded secrets in shipped sources (grep scan)', () => {
  const patterns = [
    /\bghp_[A-Za-z0-9]{20,}\b/, /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[0-9A-Za-z_-]{20,}\b/,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
    /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
    /\bsk-(?!\[)[A-Za-z0-9_-]{20,}\b/,
  ];
  const skipDirs = new Set(['tests', 'node_modules', '.git', 'dist']);
  const exts = new Set(['.html', '.js', '.kt', '.json', '.xml', '.yml',
    '.yaml', '.md', '.gradle', '.properties']);
  const offenders = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (exts.has(path.extname(entry.name))) {
        const file = path.join(dir, entry.name);
        const text = fs.readFileSync(file, 'utf8');
        for (const re of patterns) {
          // Pattern definitions (regex source) are not secrets; a real
          // key would not be followed by a character-class quantifier.
          for (const m of text.matchAll(new RegExp(re.source, 'g'))) {
            const after = text.slice(m.index + m[0].length,
              m.index + m[0].length + 12);
            if (!/^\{\d+,\}/.test(after) && !after.startsWith('-----')) {
              // The PEM pattern itself appears as a regex literal.
              if (m[0].includes('PRIVATE KEY') &&
                  /PRIVATE KEY-----\[/.test(text.slice(m.index, m.index + 60))) {
                continue;
              }
              offenders.push(path.relative(ROOT, file) + ': ' +
                m[0].slice(0, 12) + '…');
            }
          }
        }
      }
    }
  })(ROOT);
  assert.deepEqual(offenders, [],
    'secret-shaped literals in shipped sources: ' + offenders.join(', '));
});

test('release workflow: tag/version mismatch guard gates every build', () => {
  const yml = readRepo('.github/workflows/release.yml');
  assert.match(yml, /Verify tag matches app version/);
  assert.match(yml, /does not match app version/);
  assert.equal((yml.match(/needs: verify/g) || []).length, 5,
    'all five platform builds must need the verify job');
  assert.match(yml, /versionName '\$VERSION'/);
  assert.match(yml, /APP_VERSION=/);
});

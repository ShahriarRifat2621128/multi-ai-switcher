'use strict';
/*
 * Wave-1 audit pins (static): Android profile-card layout (the
 * vertical-text bug) and the ProfileActivity login flow — official
 * hosts, isolated session, OAuth popups, Google-block hint, and
 * persistent error UI.
 *
 * These are source-contract checks, labelled as such: they do NOT
 * prove device runtime behaviour. The APK still needs a phone smoke
 * test (see docs/RELEASE_CHECKLIST.md), and Google may still refuse
 * sign-in inside an embedded WebView — that is policy, not a bug
 * these tests can fix.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');

const KT = 'android/app/src/main/java/com/shahriarrifat/multiaiswitcher/';
const main = readRepo(KT + 'MainActivity.kt');
const theme = readRepo(KT + 'MatteTheme.kt');
const profile = readRepo(KT + 'ProfileActivity.kt');
const store = readRepo(KT + 'ProfileStore.kt');

// ------------------------------------------------------------- card layout
test('card (static): vertical card, weighted text, fixed/weighted actions', () => {
  const rows = main.slice(main.indexOf('private fun renderRows()'),
    main.indexOf('private fun dp('));
  // Card itself stacks top row over actions row — actions never share
  // a horizontal row with the (long) profile text, which is what
  // squeezed button labels into vertical wrapping.
  assert.match(rows, /val row = LinearLayout\(this\)\.apply \{\s*\n\s*orientation = LinearLayout\.VERTICAL/);
  assert.match(rows, /val topRow = LinearLayout\(this\)\.apply \{\s*\n\s*orientation = LinearLayout\.HORIZONTAL/);
  assert.match(rows, /val actionsRow = LinearLayout\(this\)\.apply \{\s*\n\s*orientation = LinearLayout\.HORIZONTAL/);
  assert.match(rows, /row\.addView\(topRow\)\s*\n\s*row\.addView\(actionsRow\)/);
  // Profile text takes only the remaining width and ellipsizes.
  assert.match(rows, /layoutParams = LinearLayout\.LayoutParams\(0, -2, 1f\)/);
  assert.match(rows, /ellipsize = android\.text\.TextUtils\.TruncateAt\.END/);
  // Star / menu are fixed 56x48dp slots; Open takes the rest, single line.
  assert.equal([...rows.matchAll(/LinearLayout\.LayoutParams\(dp\(56\), dp\(48\)\)/g)].length, 2);
  assert.match(rows, /LinearLayout\.LayoutParams\(0, dp\(48\), 1f\)/);
  assert.ok([...rows.matchAll(/isSingleLine = true/g)].length >= 3,
    'card action labels stay single-line');
  // Home actions are full-width rows, not shrink-wrapped buttons.
  assert.ok([...main.matchAll(/matteFullWidth\(/g)].length >= 6);
  assert.match(theme, /fun Button\.matteFullWidth/);
  assert.match(theme, /LinearLayout\.LayoutParams\.MATCH_PARENT/);
  // Header title is weighted so it cannot squeeze the menu button.
  assert.match(main, /" {2}Multi AI Switcher"[\s\S]{0,400}LayoutParams\(0, -2, 1f\)/);
});

// ---------------------------------------------------------- isolated session
test('login (static): per-slot process + data directory, stored service wins', () => {
  const manifest = readRepo('android/app/src/main/AndroidManifest.xml');
  for (let i = 0; i < 8; i++) {
    assert.match(manifest, new RegExp('android:process=":p' + i + '"'),
      'process slot p' + i);
  }
  // Data-directory suffix is set before the first WebView exists.
  assert.ok(profile.indexOf('WebView.setDataDirectorySuffix(profileId)') <
    profile.indexOf('webView = WebView(this)'),
    'suffix before WebView creation');
  assert.match(profile, /val profileId = "profile_\$currentSlot"/);
  // Stored profile is the source of truth; unknown service finishes
  // instead of loading a different service in this slot's session.
  assert.match(profile, /serviceName = stored\?\.service/);
  assert.match(profile, /if \(!clearData && serviceName !in ProfileStore\.services\)/);
  assert.ok(!profile.includes('getStringExtra("url")'),
    'no URL extra is trusted');
  // No password handling in the profile screen.
  assert.match(profile, /savePassword = false/);
  assert.match(profile, /saveFormData = false/);
});

// --------------------------------------------------------------- OAuth popup
test('login (static): OAuth popups stay in-profile under the allowlist', () => {
  assert.match(profile, /setSupportMultipleWindows\(true\)/);
  assert.match(profile, /javaScriptCanOpenWindowsAutomatically = true/);
  assert.match(profile, /override fun onCreateWindow/);
  assert.match(profile, /if \(isPopup\) return false/,
    'nested popups refused');
  // Popup child gets the same configuration + allowlist client.
  assert.match(profile, /child\.webViewClient = makeWebViewClient\(isPopup = true\)/);
  assert.match(profile, /configureWebView\(child\)/);
  assert.match(profile, /transport\.webView = child/);
  assert.match(profile, /override fun onCloseWindow/);
  // Back closes the popup before navigating the main page.
  assert.match(profile, /popupWebView != null -> closePopup\(\)/);
});

// ------------------------------------------------- Google block + error UI
test('login (static): Google hint, browser handoff honesty, error panel', () => {
  // Hint appears when Google sign-in loads, once, dismissible.
  assert.match(profile, /host == "accounts\.google\.com"/);
  assert.match(profile, /googleHintShown = true/);
  assert.match(profile, /may not be secure/);
  assert.match(profile, /does not sign in this isolated profile/);
  // No user-agent spoofing to bypass Google's embedded-browser policy.
  assert.ok(!/userAgentString/.test(profile),
    'Android must not spoof a browser user agent');
  // Browser handoff uses the clean official start URL only — never a
  // current/failing URL that could carry OAuth codes or tokens.
  assert.match(profile, /openExternal\(Uri\.parse\(startUrl\(\)\)\)/);
  assert.ok(!/openExternal\(Uri\.parse\(webView\.url/.test(profile));
  // Persistent error panel with retry/browser/dismiss, not just a toast.
  assert.match(profile, /errorPanel = LinearLayout/);
  assert.match(profile, /private fun showError\(/);
  assert.match(profile, /text = "Retry"/);
  assert.match(profile, /text = "Open official site in browser"/);
  // SSL errors are never proceeded past; renderer death is handled.
  assert.match(profile, /override fun onReceivedSslError[\s\S]{0,300}handler\.cancel\(\)/);
  assert.ok(!/handler\.proceed\(\)/.test(profile));
  assert.match(profile, /override fun onRenderProcessGone/);
  assert.match(profile, /override fun onReceivedHttpError/);
  // Plain http is blocked, not handed to the browser (https-only out).
  assert.match(profile, /"http" -> \{[\s\S]{0,400}Blocked an insecure/);
});

// ---------------------------------------------------------------- clear data
test('login (static): clear-data waits for async cookie removal', () => {
  assert.match(profile, /removeAllCookies \{ finishOnce\(\) \}/);
  assert.match(profile, /postDelayed\(\{ finishOnce\(\) \}, 3_000\)/,
    'timed fallback if the callback never fires');
  assert.match(profile, /clearSslPreferences\(\)/);
  assert.match(profile, /WebStorage\.getInstance\(\)\.deleteAllData\(\)/);
});

// ------------------------------------------------------------- official hosts
test('login (static): parent-domain IdP hosts listed for mobile redirects', () => {
  const block = store.slice(store.indexOf('val officialHosts'),
    store.indexOf('fun isAllowedProfileUrl'));
  for (const host of ['"meta.com"', '"facebook.com"', '"instagram.com"',
    '"openai.com"', '"login.live.com"', '"accounts.google.com"']) {
    assert.ok(block.includes(host), 'ProfileStore missing ' + host);
  }
  // www-only entries would miss m.facebook.com-style redirects.
  assert.ok(!block.includes('"www.facebook.com"'));
  assert.ok(!block.includes('"www.instagram.com"'));
});

'use strict';
/*
 * Wave4 (static): Android parity for the Wave3 web features plus
 * ProfileActivity file chooser + mic/camera permission handling.
 *
 * These are source-contract checks, labelled as such: they pin the
 * wiring and the security invariants (official-origin-only media,
 * user-picked files only, secret-looking text never remembered,
 * counts-only CSV, backups still secret-free). They do NOT prove
 * device runtime behaviour — no Android SDK/emulator here; the APK
 * still needs a phone smoke test (upload a photo, voice input,
 * deny mic, cancel picker) per docs/RELEASE_CHECKLIST.md.
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');

const KT = 'android/app/src/main/java/com/shahriarrifat/multiaiswitcher/';
const wave3 = readRepo(KT + 'Wave3.kt');
const main = readRepo(KT + 'MainActivity.kt');
const profile = readRepo(KT + 'ProfileActivity.kt');
const store = readRepo(KT + 'ProfileStore.kt');
const prompts = readRepo(KT + 'PromptStore.kt');
const manifest = readRepo('android/app/src/main/AndroidManifest.xml');

// ------------------------------------------------------- ranked search
test('search (static): Wave3 port keeps web scoring + Bangla-safe normalize', () => {
  // Same weights as index.html searchScore.
  for (const w of ['best = 120', 'best = 80', 'best = 55',
    'maxOf(best, 45)', 'maxOf(best, 30)', 'maxOf(best, 12)',
    'score += 40'])
    assert.ok(wave3.includes(w), 'weight ' + w);
  assert.match(wave3, /Normalizer\.Form\.NFKD/);
  // Only Latin combining accents stripped; Bangla marks survive.
  assert.match(wave3, /\\\\u0300-\\\\u036f/);
  assert.ok(!wave3.includes('\\p{M}'), 'never strip all combining marks');
  assert.match(wave3, /if \(best == 0\) return -1/, 'AND semantics');
  // Profiles + prompts both rank through the shared scorer.
  assert.match(store, /Wave3\.searchScore\(\s*\n?\s*profile\.name/);
  assert.match(prompts, /Wave3\.searchScore\(it\.title, it\.tagList\(\), it\.body, query\)/);
  assert.match(main, /Wave3\.searchSnippet\(/);
  assert.match(main, /briefMatches/);
});

test('recent searches (static): capped, secret-guarded, local only', () => {
  assert.match(wave3, /q\.length < 2 \|\| looksSecret\(q\)/);
  assert.match(wave3, /\.take\(8\)/);
  assert.match(store, /fun rememberRecentSearch/);
  assert.match(store, /list\.filter \{ !Wave3\.looksSecret\(it\) \}/,
    'load re-runs the secret guard');
  assert.match(main, /RECENT SEARCHES/);
  assert.match(main, /Clear history/);
  assert.match(main, /clearRecentSearches/);
  // Never in backup export.
  const exportBlock = store.slice(store.indexOf('fun exportJson'),
    store.indexOf('fun importJson'));
  assert.ok(!exportBlock.includes('recentSearches'),
    'recent searches stay on device');
  assert.ok(!exportBlock.includes('promptVarMemory'),
    'remembered variables stay on device');
  assert.ok(!exportBlock.includes('checklistFlags'),
    'checklist flags stay on device');
});

// ------------------------------------------------------------ vault
test('vault briefs (static): pinned/sortable/duplicate/word count', () => {
  assert.match(store, /data class SavedBrief/);
  assert.match(store, /MAX_SAVED_BRIEFS = 200/);
  assert.match(store, /fun addSavedBrief/);
  assert.match(store, /fun setSavedBriefPinned/);
  assert.match(store, /fun duplicateSavedBrief/);
  assert.match(store, /fun deleteSavedBrief/);
  assert.match(wave3, /compareByDescending<T> \{ pinned\(it\) \}/,
    'pinned first in every sort');
  for (const mode of ['newest', 'oldest', 'title', 'largest'])
    assert.ok(store.includes('"' + mode + '"'), 'sort mode ' + mode);
  assert.match(main, /Save as titled brief/);
  assert.match(main, /showSavedBriefs/);
  assert.match(main, /Wave3\.wordCount/);
  // Clear vault leaves nothing vault-shaped behind.
  const clear = store.slice(store.indexOf('fun clearVault'),
    store.indexOf('data class SavedBrief'));
  assert.match(clear, /remove\("vaultBriefs"\)/);
  // Backup carries briefs allowlisted; import caps + dedupes ids.
  assert.match(store, /\.put\("vaultBriefs", savedBriefsJson/);
  assert.match(store, /distinctBy \{ it\.id \}\s*\n?\s*\.take\(MAX_SAVED_BRIEFS\)/);
});

// ----------------------------------------------------------- prompts
test('prompt library (static): favorites, sorts, variables, duplicate', () => {
  assert.match(prompts, /val favorite: Boolean = false/);
  assert.match(prompts, /val lastUsed: Long = 0L/);
  assert.match(prompts, /fun setFavorite/);
  assert.match(prompts, /fun duplicate/);
  assert.match(prompts, /lastUsed = now/, 'copy stamps last-used');
  assert.match(prompts, /Wave3\.librarySort\(/);
  for (const mode of ['used', 'copied', 'newest', 'title'])
    assert.ok(prompts.includes('"' + mode + '"'), 'sort mode ' + mode);
  // New fields survive load/save/backup/import allowlists.
  assert.equal([...prompts.matchAll(/\.put\("favorite", p\.favorite\)/g)].length, 2);
  assert.equal([...prompts.matchAll(/\.put\("lastUsed", p\.lastUsed\)/g)].length, 2);
  assert.match(prompts, /favorite = o\.optBoolean\("favorite", false\)/);
  // Editing keeps count/last-used instead of resetting them.
  assert.match(prompts, /useCount = existing\?\.useCount \?: 0/);
  assert.match(prompts, /lastUsed = existing\?\.lastUsed \?: 0L/);
  // Variable memory: sanitized, secret-looking never stored.
  assert.match(wave3, /fun sanitizeVarMemory/);
  assert.match(wave3, /looksSecret\(key\) \|\| looksSecret\(value\)/);
  assert.match(prompts, /Wave3\.sanitizeVarMemory\(map\)/);
  assert.match(main, /Wave3\.promptVariables\(prompt\.body\)/);
  assert.match(main, /!Wave3\.looksSecret\(answer\)/);
  assert.match(main, /Favorites only/);
  // Pack export still filters secrets via the single shared regex.
  assert.match(prompts, /private val secretRe = Wave3\.secretRegex/);
  assert.match(prompts, /secretRe\.containsMatchIn/);
});

// -------------------------------------------------------------- stats
test('stats (static): per-day counts, insights, counts-only CSV', () => {
  assert.match(store, /fun perDayStats/);
  assert.match(store, /recordPerDayOpen/);
  assert.match(store, /previousActive >= 0 && previousActive != slot/,
    'switch = different profile than active');
  assert.match(wave3, /fun statsInsights/);
  assert.match(wave3, /fun statsCsv/);
  assert.match(wave3, /"date,opens,switches"/);
  assert.ok(!/statsCsv[\s\S]{0,400}profile/i.test(wave3),
    'CSV carries no profile data');
  assert.match(main, /Export stats CSV/);
  assert.match(main, /Wave3\.statsCsv\(ProfileStore\.perDayStats/);
  assert.match(main, /last 7 days:/);
  assert.match(main, /switch rate/);
  // Backup: per-day counts allowlisted on import (date keys + caps).
  assert.match(store, /\.put\("perDayStats", perDay\)/);
  assert.match(store, /Wave3\.isDayKey\(key\)/);
});

// ---------------------------------------------------------- checklist
test('checklist (static): resumable, auto-detect, hide/reshow', () => {
  assert.match(wave3, /listOf\("profile", "open", "vault", "prompt", "search", "backup"\)/);
  assert.match(wave3, /fun onboardingProgress/);
  assert.match(store, /fun checklistFlags/);
  assert.match(store, /it\.lastOpenedAt > 0L \|\| it\.openCount > 0/,
    'open auto-detected');
  assert.match(main, /renderChecklistCard/);
  assert.match(main, /Hide checklist/);
  assert.match(main, /log in on the official site only/);
  assert.match(main, /setChecklistDismissed\(this, false\)/,
    'Settings replay reshows it');
  for (const key of ['profile', 'prompt', 'backup'])
    assert.ok(main.includes('checklistFlag(this, "' + key + '")'),
      key + ' flag hooked in MainActivity');
  assert.ok(store.includes('checklistFlag(context, "search")'));
  assert.ok(store.includes('checklistFlag(context, "vault")'));
});

// -------------------------------------------------------- file chooser
test('file chooser (static): picker, capture, always answered', () => {
  assert.match(profile, /override fun onShowFileChooser/);
  assert.match(profile, /Intent\.ACTION_OPEN_DOCUMENT/);
  assert.match(profile, /Wave3\.chooserMimeTypes\(params\?\.acceptTypes\)/);
  assert.match(profile, /EXTRA_ALLOW_MULTIPLE/);
  assert.match(profile, /isCaptureEnabled/);
  assert.match(profile, /MediaStore\.ACTION_IMAGE_CAPTURE/);
  assert.match(profile, /MediaStore\.ACTION_VIDEO_CAPTURE/);
  assert.match(profile, /FileProvider\.getUriForFile/);
  assert.match(profile, /FLAG_GRANT_WRITE_URI_PERMISSION/);
  // Cancel/supersede/destroy all answer null; result delivers URIs.
  assert.match(profile, /filePathCallback\?\.onReceiveValue\(null\)/);
  assert.match(profile, /callback\?\.onReceiveValue\(uris\)/);
  assert.match(profile, /clipData/);
  const destroy = profile.slice(profile.indexOf('override fun onDestroy'));
  assert.match(destroy, /cancelFileChooser\(\)/);
  // Provider exposes only the capture cache folder, not exported.
  assert.match(manifest, /androidx\.core\.content\.FileProvider/);
  assert.match(manifest, /android:exported="false"\s*\n?\s*android:grantUriPermissions="true"/);
  const paths = readRepo('android/app/src/main/res/xml/file_paths.xml');
  assert.match(paths, /cache-path name="capture" path="capture\/"/);
  assert.ok(!paths.includes('files-path') && !paths.includes('root-path'),
    'no broad storage exposure');
  // Accept types are hints only: sanitized MIME list, capped.
  assert.match(wave3, /fun chooserMimeTypes/);
  assert.match(wave3, /\.take\(16\)/);
});

// --------------------------------------------------- mic/camera grants
test('media permission (static): official origin + runtime grant only', () => {
  assert.match(manifest, /android\.permission\.RECORD_AUDIO/);
  assert.match(manifest, /android\.permission\.CAMERA/);
  assert.match(manifest, /android\.hardware\.camera"[^>]*android:required="false"/s);
  assert.match(profile, /override fun onPermissionRequest/);
  assert.match(profile, /ProfileStore\.isAllowedProfileUrl\(\s*\n?\s*serviceName, request\.origin/);
  assert.match(profile, /Wave3\.allowedWebResources\(/);
  // Only audio/video capture can ever be granted.
  const allowed = wave3.slice(wave3.indexOf('fun allowedWebResources'),
    wave3.indexOf('fun chooserMimeTypes'));
  assert.match(allowed, /RESOURCE_AUDIO_CAPTURE/);
  assert.match(allowed, /RESOURCE_VIDEO_CAPTURE/);
  assert.ok(!/GEOLOCATION|NOTIFICATION|MIDI|PROTECTED_MEDIA/.test(allowed),
    'no other resource is grantable');
  assert.match(allowed, /if \(!originAllowed\) return emptyList\(\)/);
  // Runtime permission first; partial grants honoured per resource.
  assert.match(profile, /Manifest\.permission\.RECORD_AUDIO/);
  assert.match(profile, /Manifest\.permission\.CAMERA/);
  assert.match(profile, /requestPermissions\(missing\.toTypedArray\(\)/);
  assert.match(profile, /override fun onRequestPermissionsResult/);
  assert.match(profile, /request\.deny\(\)/);
  assert.match(profile, /request\.grant\(granted\.toTypedArray\(\)\)/);
  assert.match(profile, /onPermissionRequestCanceled/);
  const destroy = profile.slice(profile.indexOf('override fun onDestroy'));
  assert.match(destroy, /pendingPermissionRequest\?\.deny\(\)/);
});

// ------------------------------------------------------------ security
test('security (static): no new password surface, allowlist unchanged', () => {
  // Media/file features add no credential handling anywhere.
  for (const [name, src] of [['Wave3', wave3], ['Profile', profile]])
    assert.ok(!/(?<!save)password\s*[:=]/i.test(src.replace(/passwords/g, '')),
      name + ' has no password assignment');
  assert.match(profile, /savePassword = false/);
  assert.match(profile, /isAllowedProfileUrl/);
  // Manifest permissions are exactly internet + mic + camera.
  const perms = [...manifest.matchAll(/uses-permission android:name="android\.permission\.([A-Z_]+)"/g)]
    .map((m) => m[1]).sort();
  assert.deepEqual(perms, ['CAMERA', 'INTERNET', 'RECORD_AUDIO']);
});

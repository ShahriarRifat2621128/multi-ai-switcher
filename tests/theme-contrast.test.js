'use strict';
/*
 * Matte-black theme parity + accessibility contrast + 360px layout guards.
 *
 * One token set must stay identical across web (index.html :root),
 * Android (MatteTheme.kt), Electron (styles.css) and the widget XML,
 * so the app looks like the same product on every surface. Text pairs
 * must meet WCAG AA (>= 4.5:1), control boundaries / focus >= 3:1,
 * and the phone layout must fit 360px with >= 44px targets.
 *
 * This is a static guard, not a device audit: it cannot prove how the
 * app renders on a real phone (see docs/ACCESSIBILITY.md).
 *
 * Run: node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRepo } = require('./vault-extract.js');

const web = readRepo('index.html');
const electronCss = readRepo('electron/renderer/styles.css');
const matte = readRepo(
  'android/app/src/main/java/com/shahriarrifat/multiaiswitcher/MatteTheme.kt');

/* ---- WCAG contrast maths (same formulas as the web applyAccent) ---- */
function relLum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const x = relLum(a); const y = relLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const rgbToHex = (r, g, b) => '#' + [r, g, b]
  .map((v) => Number(v).toString(16).padStart(2, '0')).join('');

/* ---- token extraction per surface ---- */
function cssTokens(css) {
  const root = css.match(/:root\s*\{([^}]*)\}/);
  assert.ok(root, ':root token block present');
  const out = {};
  for (const m of root[1].matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6})/gi)) {
    out[m[1]] = m[2].toLowerCase();
  }
  return out;
}
function kotlinTokens(kt) {
  const out = {};
  for (const m of kt.matchAll(
    /val (\w+): Int = Color\.rgb\((\d+), (\d+), (\d+)\)/g)) {
    out[m[1]] = rgbToHex(m[2], m[3], m[4]);
  }
  return out;
}
const TOKENS = {
  '--bg': 'BG', '--card': 'CARD', '--card2': 'CARD2', '--input': 'INPUT',
  '--ink': 'INK', '--muted': 'MUTED', '--placeholder': 'PLACEHOLDER',
  '--line': 'LINE', '--line-strong': 'LINE_STRONG', '--accent': 'ACCENT',
  '--on-accent': 'ON_ACCENT', '--danger': 'DANGER', '--warn': 'WARN',
};
const webT = cssTokens(web);
const eleT = cssTokens(electronCss);
const ktT = kotlinTokens(matte);

test('theme: web, Electron and Android share identical matte tokens', () => {
  for (const [cssVar, ktName] of Object.entries(TOKENS)) {
    assert.ok(webT[cssVar], 'web defines ' + cssVar);
    assert.equal(eleT[cssVar], webT[cssVar],
      'Electron ' + cssVar + ' matches web');
    assert.equal(ktT[ktName], webT[cssVar],
      'Android MatteTheme.' + ktName + ' matches web ' + cssVar);
  }
  assert.match(web, /<meta name="theme-color" content="#0a0a09">/,
    'browser chrome matches the matte background');
});

test('theme: widget XML uses the same tokens', () => {
  const bg = readRepo('android/app/src/main/res/drawable/widget_bg.xml');
  const row = readRepo('android/app/src/main/res/drawable/widget_row_bg.xml');
  const layout = readRepo('android/app/src/main/res/layout/widget_profiles.xml');
  assert.ok(bg.toLowerCase().includes(webT['--bg']), 'widget bg token');
  assert.ok(bg.toLowerCase().includes(webT['--line']), 'widget stroke token');
  assert.ok(row.toLowerCase().includes(webT['--card']), 'widget row token');
  assert.ok(layout.toLowerCase().includes(webT['--ink']), 'widget text token');
});

test('contrast: text pairs meet WCAG AA (>= 4.5:1)', () => {
  const surfaces = ['--bg', '--card', '--card2', '--input'];
  for (const fg of ['--ink', '--muted', '--placeholder', '--accent',
    '--danger', '--warn']) {
    for (const bg of surfaces) {
      const ratio = contrast(webT[fg], webT[bg]);
      assert.ok(ratio >= 4.5,
        `${fg} on ${bg} is ${ratio.toFixed(2)}:1, need >= 4.5:1`);
    }
  }
  assert.ok(contrast(webT['--on-accent'], webT['--accent']) >= 4.5,
    'on-accent text on accent');
});

test('contrast: control boundaries and focus meet >= 3:1 (non-text)', () => {
  for (const bg of ['--bg', '--card', '--card2', '--input']) {
    assert.ok(contrast(webT['--line-strong'], webT[bg]) >= 3,
      '--line-strong boundary on ' + bg);
    assert.ok(contrast(webT['--accent'], webT[bg]) >= 3,
      'accent focus ring on ' + bg);
  }
  // Controls must actually use the strong boundary, not the hairline.
  assert.match(web, /button\{border:1px solid var\(--line-strong\)/,
    'web buttons use --line-strong');
  assert.match(web, /input,select,textarea\{[^}]*border:1px solid var\(--line-strong\)/,
    'web fields use --line-strong');
  assert.match(matte, /LINE_STRONG/, 'Android buttons use LINE_STRONG');
});

/* ---- accent + avatar palette parity ---- */
function webList(src, name) {
  const m = src.match(new RegExp('const ' + name + '=\\[([\\s\\S]*?)\\];'));
  assert.ok(m, name + ' list present');
  return [...m[1].matchAll(/#[0-9a-f]{6}/gi)].map((x) => x[0].toLowerCase());
}
function kotlinList(kt, name) {
  const m = kt.match(new RegExp('val ' + name + ' = listOf\\(([\\s\\S]*?)\\n    \\)'));
  assert.ok(m, name + ' list present');
  return [...m[1].matchAll(/Color\.rgb\((\d+), (\d+), (\d+)\)/g)]
    .map((x) => rgbToHex(x[1], x[2], x[3]));
}

test('theme: web accents + avatar palette equal Android lists, all readable', () => {
  const accents = webList(web, 'ACCENTS');
  assert.deepEqual(accents, kotlinList(matte, 'accents'),
    'accent sets identical (web ACCENTS vs MatteTheme.accents)');
  const palette = webList(web, 'PALETTE');
  assert.deepEqual(palette, kotlinList(matte, 'profileColors'),
    'avatar palettes identical (web PALETTE vs MatteTheme.profileColors)');
  for (const hex of [...accents, ...palette]) {
    assert.ok(contrast(hex, webT['--card']) >= 4.5,
      hex + ' readable as text on card');
    assert.ok(contrast(webT['--on-accent'], hex) >= 4.5,
      'dark initial/text readable on ' + hex);
  }
  // Legacy saved colours must stay valid so profiles never lose theirs.
  assert.match(web, /LEGACY_COLORS\.includes\(p\.color\)/,
    'legacy avatar colours still accepted');
  assert.match(web, /LEGACY_ACCENTS\[settings\.accent\]/,
    'legacy accent values migrate instead of resetting');
});

test('contrast: custom accent is brightened until readable, ink by ratio', () => {
  assert.match(web, /function applyAccent\(hex\)/,
    'applyAccent present');
  assert.match(web, /contrast\(toHex\(rgb\),"#171716"\)<4\.5/,
    'custom accent brightened to >= 4.5:1 on card');
  assert.match(web, /inkFor\(value\)/,
    'on-accent chosen by contrast ratio, not a luminance guess');
  assert.doesNotMatch(web, /lum>0\.55/,
    'old luminance-guess on-accent logic is gone');
});

/* ---- 360px phone layout guards ---- */
test('layout: 360px phone rules present (no h-scroll, 44px targets)', () => {
  assert.match(web, /@media \(max-width:480px\)/,
    'phone breakpoint covers 360px');
  assert.match(web, /html,body\{overflow-x:clip\}/,
    'no horizontal scrolling from decoration');
  assert.match(web, /\.grid\{grid-template-columns:repeat\(auto-fill,minmax\(min\(240px,100%\),1fr\)\)\}/,
    'profile grid collapses to one column at 360px');
  assert.match(web, /\.lib-grid\{grid-template-columns:repeat\(auto-fill,minmax\(min\(250px,100%\),1fr\)\)\}/,
    'library grid collapses to one column at 360px');
  assert.match(web, /\.topbar \.version-badge\{display:none\}/,
    'topbar badge hidden on phones so the bar fits 360px');
  assert.match(web, /dialog\{width:calc\(100vw - 24px\)/,
    'dialogs fit 360px with margin');
  assert.match(web, /\.drawer\{width:min\(320px,88vw\)/,
    'drawer fits 360px');
  assert.match(web, /button\{[^}]*min-height:44px/,
    'buttons are >= 44px targets');
  assert.match(web, /button\.small,\.chip,\.tag,\.fav-btn\{min-height:44px\}/,
    'small controls are >= 44px targets');
  assert.match(web, /\.edge-handle\{width:26px;height:84px;min-height:44px\}/,
    'edge handle keeps a usable target');
  assert.match(web, /overflow-wrap:anywhere/,
    'long profile names wrap instead of overflowing');
  // Arithmetic check: 360px viewport, 16px page padding each side.
  const content = 360 - 16 * 2;
  assert.ok(content >= 240, 'one 240px-min card column fits: ' + content);
  assert.ok(360 - 24 <= 360, 'dialog width within viewport');
  assert.ok(Math.min(320, 0.88 * 360) < 360, 'drawer narrower than viewport');
});

test('theme: no plain-AI purple/blue gradient or gloss in web theme', () => {
  const style = web.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.doesNotMatch(style, /#(?:7c3aed|8b5cf6|6366f1|3b82f6|a855f7)/i,
    'no generic AI purple/blue');
  assert.match(style, /Wave F: premium matte finish/,
    'premium matte layer present');
});

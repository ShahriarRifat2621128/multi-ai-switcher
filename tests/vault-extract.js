'use strict';
/*
 * Test helper (not a test file): load the Context Vault brief builder
 * exactly as shipped in a platform source file, without executing the
 * surrounding app. The brief block is self-contained plain JS ending in
 * a module.exports guard, so it can be lifted out by its markers and
 * evaluated in isolation. This lets tests pin the *shipped* web and
 * Electron copies, not only the reference copy in vault-brief.test.js.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function readRepo(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

/** Raw source of the brief-builder block in a file (for parity checks). */
function vaultBlockSource(relPath) {
  const text = readRepo(relPath);
  const start = text.indexOf('const VAULT_BRIEF_DEFAULTS');
  if (start < 0) throw new Error(relPath + ': VAULT_BRIEF_DEFAULTS not found');
  const exportsAt = text.indexOf('module.exports = { makeBrief', start);
  if (exportsAt < 0) throw new Error(relPath + ': brief module.exports not found');
  const end = text.indexOf('\n}', exportsAt);
  if (end < 0) throw new Error(relPath + ': brief block end not found');
  return text.slice(start, end + 2);
}

/** Evaluate the brief block from a file and return its exports. */
function loadVault(relPath) {
  const mod = { exports: {} };
  // The block only defines consts/functions and assigns module.exports.
  new Function('module', 'exports', vaultBlockSource(relPath))(mod, mod.exports);
  return mod.exports;
}

module.exports = { ROOT, readRepo, vaultBlockSource, loadVault };

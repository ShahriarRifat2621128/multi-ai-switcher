'use strict';

/**
 * Multi AI Switcher — Electron main process.
 *
 * Security model
 * --------------
 * - This app has NO password fields and never reads, stores or transmits
 *   passwords or tokens. Sign-in happens only on each service's official
 *   website, inside that profile's own isolated session partition
 *   (`persist:profile-<id>`), exactly like a separate browser profile.
 * - The shell UI (profile list / drawer / Context Vault) is a local renderer
 *   with contextIsolation on, nodeIntegration off, sandbox on, and a small
 *   preload bridge. Profile web pages get NO preload and NO Node access.
 * - Profile pages may only navigate to an allowlist of official hosts for
 *   their service (plus the well-known identity-provider hosts those official
 *   login pages redirect to). Anything else is blocked in-app; plain https
 *   links are handed to the system browser instead.
 * - The renderer can never supply a URL: it sends a profile id / service name
 *   and the main process derives the official URL itself.
 * - Only profile metadata (id, name, service) and Context Vault briefs the
 *   user pastes themselves are stored, locally, in the app's userData folder.
 */

// Guarded so the pure helpers below can be unit-tested under plain Node
// (where require('electron') yields a path string, not the API).
let electronApi = {};
try {
  const loaded = require('electron');
  if (loaded && typeof loaded === 'object') electronApi = loaded;
} catch { /* plain Node test run */ }
const {
  app, BrowserWindow, WebContentsView, ipcMain, session, shell, clipboard,
  Menu, Tray, nativeImage, Notification,
} = electronApi;
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');

const TOPBAR_HEIGHT = 56;
/** Performance: profile views are created lazily on first open (never at
 *  startup / for the drawer) and at most this many stay alive; the least
 *  recently used hidden view is destroyed. Its session partition persists
 *  on disk, so reopening just reloads the official site — no re-login
 *  unless the site itself expired the session. */
const MAX_LIVE_VIEWS = 4;
const ACCENTS = ['mint', 'amber', 'sky', 'rose', 'violet', 'mono', 'custom'];
const BACKUP_KIND = 'multi-ai-switcher-backup';
const BACKUP_VERSION = 1;
/** Update checks are read-only: one GET to the GitHub Releases API for this
 *  repo, a notification/banner if a newer tag exists, and a link the user
 *  may open themselves. Nothing is ever downloaded or installed silently. */
const UPDATE_REPO = 'ShahriarRifat2621128/multi-ai-switcher';
const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`;
const FONT_SCALES = [90, 100, 110, 125];
const SESSION_REMINDER_DAYS = [0, 30, 60, 90, 180];
const LANGUAGES = ['en', 'bn']; // English default; Bangla is an opt-in UI toggle
const DAY_MS = 24 * 60 * 60 * 1000;
const VAULT_SORTS = ['newest', 'oldest', 'title', 'largest'];
const LIBRARY_SORTS = ['used', 'copied', 'newest', 'title'];
/** Secret-shaped text (same shape as web SECRET_LIKE / Android Wave3):
 *  never remembered as a recent search or prompt-variable value, and
 *  never exported in a shareable prompt pack. A safety net, not a proof. */
const SECRET_LIKE_RE =
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})\b|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}|\b[a-z][a-z0-9+.-]*:\/\/[^\s\/:@]+:[^\s\/@]+@|\b[\w-]*?(?:password|passwd|pwd|api[_ -]?key|access[_ -]?token|auth[_ -]?token|refresh[_ -]?token|id[_ -]?token|client[_ -]?secret|private[_ -]?key|secret|token|cookie|session[_ -]?(?:id|token|cookie))(?:[_-][\w-]+)*\s*[:=]\s*\S+/i;
const PROMPT_PACK_SECRET_RE = SECRET_LIKE_RE;
function looksSecret(text) { return SECRET_LIKE_RE.test(String(text || '')); }

/**
 * Official services. `hosts` entries match the host itself and subdomains.
 * Parent domains (meta.com, facebook.com, openai.com, …) are listed on
 * purpose: login redirects land on m.facebook.com / auth.openai.com /
 * login.live.com (personal Microsoft accounts), which a www-only entry
 * would not match. Keep in sync with Android ProfileStore.officialHosts.
 */
const SERVICES = {
  Muse: {
    url: 'https://muse.ai',
    hosts: ['muse.ai', 'meta.com', 'facebook.com', 'instagram.com', 'accounts.google.com'],
  },
  ChatGPT: {
    url: 'https://chatgpt.com',
    hosts: ['chatgpt.com', 'openai.com', 'accounts.google.com', 'login.microsoftonline.com', 'login.live.com', 'appleid.apple.com'],
  },
  Claude: {
    url: 'https://claude.ai',
    hosts: ['claude.ai', 'accounts.google.com', 'appleid.apple.com'],
  },
  Gemini: {
    url: 'https://gemini.google.com',
    hosts: ['gemini.google.com', 'accounts.google.com', 'myaccount.google.com'],
  },
};

let mainWindow = null;
/** @type {Map<string, Electron.WebContentsView>} profile id -> live view */
const profileViews = new Map();
/** Live view ids, least-recently-shown first (for LRU eviction). */
const viewRecency = [];
let activeProfileId = null;
let overlayOpen = false; // drawer / dialog / home / vault shown above the profile view
let tray = null;
let isQuitting = false;
let lastUpdateResult = null; // validated in main; renderer never supplies a URL
let pendingMenuAction = null; // menu/tray action clicked before renderer was ready
let macrosCache = null; // keyboard macros, cached so key handling never hits disk
let macroRecordingUntil = 0; // while recording a combo, shortcuts stand down

// ---------------------------------------------------------------------------
// Local state (metadata + vault only — never credentials)
// ---------------------------------------------------------------------------

function stateFile(name) {
  return path.join(app.getPath('userData'), name);
}

/**
 * Crash-safe JSON storage.
 * Write: serialize -> unique temp file in the same directory -> fsync ->
 * snapshot the previous good file to `<name>.bak` -> atomic rename over the
 * target -> best-effort directory fsync. A crash/power loss at any point
 * leaves either the old file, the new file, or a restorable `.bak` — never
 * a half-written target.
 * Read: parse the target; if it is missing/corrupt, fall back to `.bak`
 * and restore it over the target (best effort) so the next read is clean.
 */
function fsyncDir(dir) {
  let fd;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch {
    /* directory fsync is unsupported on some platforms (e.g. Windows) */
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* already closed */ }
    }
  }
}

function writeJsonAtomic(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const tmp = `${file}.tmp-${stamp}`;
  const bakTmp = `${file}.bak.tmp-${stamp}`;
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeFileSync(fd, JSON.stringify(value, null, 2), 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // Keep the previous *parseable* file as the backup before replacing it.
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.copyFileSync(file, bakTmp);
      const bakFd = fs.openSync(bakTmp, 'r+');
      try { fs.fsyncSync(bakFd); } finally { fs.closeSync(bakFd); }
      fs.renameSync(bakTmp, `${file}.bak`);
    } catch {
      try { fs.unlinkSync(bakTmp); } catch { /* no previous good file */ }
    }
    fs.renameSync(tmp, file);
    fsyncDir(dir);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* temp may not exist */ }
    try { fs.unlinkSync(bakTmp); } catch { /* backup temp may not exist */ }
    throw err;
  }
}

function readJsonFile(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    try {
      const backup = JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8'));
      // Self-heal: restore the last good copy over the corrupt/missing file.
      try { writeJsonAtomic(file, backup); } catch { /* read still succeeds */ }
      return backup;
    } catch {
      return fallback;
    }
  }
}

function readJson(name, fallback) {
  return readJsonFile(stateFile(name), fallback);
}

function writeJson(name, value) {
  writeJsonAtomic(stateFile(name), value);
}

function isValidStoredProfile(p) {
  return Boolean(
    p &&
      typeof p.id === 'string' &&
      /^[a-z0-9][a-z0-9-]{0,63}$/.test(p.id) &&
      typeof p.name === 'string' &&
      p.name.trim().length > 0 &&
      Object.prototype.hasOwnProperty.call(SERVICES, p.service)
  );
}

/** Group label: short free text, '' = ungrouped. */
function cleanGroup(group) {
  return String(group || '').trim().replace(/\s+/g, ' ').slice(0, 40);
}

/** Tags: array or comma string -> deduped lowercase list, max 8 x 24 chars. */
function cleanTags(tags) {
  const list = Array.isArray(tags) ? tags : String(tags || '').split(',');
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const tag = String(raw || '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 24);
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
      if (out.length >= 8) break;
    }
  }
  return out;
}

/**
 * Private per-profile note: short local reminder text (e.g. "exam prep
 * account"). It is metadata, so it IS included in backup exports — the UI
 * says so and warns never to put a password in it. Control characters
 * (except newlines) are stripped; capped at 500 chars.
 */
function cleanNote(note) {
  return String(note || '')
    .replace(/[^\P{C}\n]/gu, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, 500);
}

/**
 * Allowlist-copy a profile: ONLY these metadata fields ever persist or
 * leave the app (backup export). Anything else on the object — a stray
 * password/token/cookie field included — is dropped by construction.
 */
function normalizeProfile(p) {
  return {
    id: p.id,
    name: String(p.name).trim().slice(0, 60),
    service: p.service,
    group: cleanGroup(p.group),
    tags: cleanTags(p.tags),
    pinned: Boolean(p.pinned),
    favorite: Boolean(p.favorite),
    note: cleanNote(p.note),
    createdAt: Number(p.createdAt) || 0,
    lastOpenedAt: Number(p.lastOpenedAt) || 0,
    // When this profile's session partition was last wiped (0 = never).
    // Session age for health reminders counts from max(createdAt, this).
    lastClearedAt: Number(p.lastClearedAt) || 0,
  };
}

function loadProfiles() {
  const raw = readJson('profiles.json', []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidStoredProfile).map(normalizeProfile);
}

function saveProfiles(profiles) {
  writeJson('profiles.json', profiles.map(normalizeProfile));
}

const VAULT_MAX_VERSIONS = 20; // per brief, matching the web build
const VAULT_VERSION_CHARS = 30000; // per stored version (web parity)

/** One stored brief version; allowlist-copy, unknown fields dropped. */
function cleanVaultVersion(v, fallbackAt, fallbackFrom) {
  if (!v || typeof v.brief !== 'string') return null;
  return {
    at: Number(v.at) || fallbackAt || Date.now(),
    brief: String(v.brief).slice(0, VAULT_VERSION_CHARS),
    from: String(v.from == null ? fallbackFrom || '' : v.from).slice(0, 120),
  };
}

/**
 * Allowlist-copy vault briefs, with version history (parity with web):
 * each brief keeps its last 20 versions on this device. Briefs saved by
 * older builds (no id/versions) migrate in place: a stable id is derived
 * from the content and the current brief becomes version 1. The latest
 * version always matches the current brief, so editing + saving a brief
 * appends a version instead of losing the previous text. Duplicate ids
 * and consecutive duplicate versions collapse.
 */
function cleanVaultItems(items) {
  if (!Array.isArray(items)) return [];
  const seenIds = new Set();
  const out = [];
  for (const x of items) {
    if (!x || typeof x.brief !== 'string' || out.length >= 200) continue;
    const at = Number(x.at) || Date.now();
    const title = String(x.title || 'Brief').slice(0, 120);
    const from = String(x.from || '').slice(0, 120);
    const brief = String(x.brief).slice(0, 200000);
    let id = typeof x.id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x.id)
      ? x.id
      : `v-${crypto.createHash('sha256')
          .update(`${at}|${title}|${brief}`).digest('hex').slice(0, 24)}`;
    if (seenIds.has(id)) {
      // Same content saved twice: keep both, with a distinct local id.
      let n = 2;
      while (seenIds.has(`${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    seenIds.add(id);
    let versions = (Array.isArray(x.versions) ? x.versions : [])
      .map((v) => cleanVaultVersion(v, at, from))
      .filter(Boolean)
      .filter((v, i, all) => i === 0 || v.brief !== all[i - 1].brief)
      .slice(-VAULT_MAX_VERSIONS);
    const latestBrief = brief.slice(0, VAULT_VERSION_CHARS);
    if (!versions.length || versions[versions.length - 1].brief !== latestBrief) {
      versions = [...versions, { at, brief: latestBrief, from }]
        .slice(-VAULT_MAX_VERSIONS);
    }
    out.push({ id, title, from, brief, at, pinned: x.pinned === true, versions });
  }
  return out;
}

function loadVault() {
  return cleanVaultItems(readJson('vault.json', []));
}

/** Vault -> Markdown document (user-initiated export; local data only). */
function vaultToMarkdown(items, exportedAt) {
  const clean = cleanVaultItems(items);
  const when = exportedAt instanceof Date ? exportedAt : new Date(exportedAt || Date.now());
  const lines = [
    '# Context Vault — Multi AI Switcher',
    '',
    `Exported ${when.toISOString()} · ${clean.length} brief(s) · local export, no passwords/cookies/sessions`,
    '',
  ];
  if (!clean.length) lines.push('_No saved briefs yet._', '');
  clean.forEach((item, i) => {
    const title = String(item.title || 'Brief').replace(/\s+/g, ' ').trim() || 'Brief';
    lines.push(`## ${i + 1}. ${title}`, '');
    const meta = [item.from ? `From: ${String(item.from).replace(/\s+/g, ' ').trim()}` : '',
      item.at ? `Saved: ${new Date(item.at).toISOString()}` : '',
      item.pinned ? 'Pinned' : '',
      item.versions && item.versions.length > 1
        ? `${item.versions.length} versions kept on device (latest shown)` : '',
    ].filter(Boolean);
    if (meta.length) lines.push(`_${meta.join(' · ')}_`, '');
    lines.push(String(item.brief).trim(), '', '---', '');
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Prompt library + snippets (local only; copied to clipboard by the user,
// never typed into a profile page by the app)
// ---------------------------------------------------------------------------

const PROMPT_KINDS = ['prompt', 'snippet'];

function cleanPromptItem(x, now) {
  if (!x || typeof x.body !== 'string' || !x.body.trim()) return null;
  const id = typeof x.id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x.id)
    ? x.id
    : crypto.randomUUID().replace(/[^a-z0-9-]/gi, '').toLowerCase();
  const at = Number(now) || Date.now();
  return {
    id,
    kind: PROMPT_KINDS.includes(x.kind) ? x.kind : 'prompt',
    title: String(x.title || 'Untitled').trim().slice(0, 120) || 'Untitled',
    body: String(x.body).slice(0, x.kind === 'snippet' ? 4000 : 20000),
    category: cleanGroup(x.category),
    tags: cleanTags(x.tags),
    pinned: Boolean(x.pinned),
    favorite: x.favorite === true,
    createdAt: Number(x.createdAt) || at,
    updatedAt: Number(x.updatedAt) || at,
    useCount: Math.min(1000000, Math.max(0, Math.floor(Number(x.useCount) || 0))),
    lastUsedAt: Math.max(0, Number(x.lastUsedAt) || 0),
  };
}

/** Allowlist-copy prompt/snippet items; secrets-shaped extra fields drop. */
function cleanPrompts(items, now) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of items) {
    const item = cleanPromptItem(raw, now);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
      if (out.length >= 500) break;
    }
  }
  return out;
}

function loadPrompts() {
  return cleanPrompts(readJson('prompts.json', []));
}

function savePrompts(items) {
  const clean = cleanPrompts(items);
  writeJson('prompts.json', clean);
  return clean;
}

function promptsToMarkdown(items, exportedAt) {
  const clean = cleanPrompts(items);
  const when = exportedAt instanceof Date ? exportedAt : new Date(exportedAt || Date.now());
  const lines = ['# Prompt Library — Multi AI Switcher', '',
    `Exported ${when.toISOString()} · ${clean.length} item(s)`, ''];
  if (!clean.length) lines.push('_No prompts or snippets yet._', '');
  clean.forEach((item, i) => {
    lines.push(`## ${i + 1}. ${item.title.replace(/\s+/g, ' ')}`, '');
    const meta = [item.kind, item.category, ...(item.tags || []).map((t) => `#${t}`)].filter(Boolean);
    lines.push(`_${meta.join(' · ')}_`, '', item.body.trim(), '', '---', '');
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Prompt packs: shareable JSON export / merge-import (web + Android parity).
// Export carries BOTH shapes so every build can read it: the web shape
// ({app,type:"prompt-pack",version:1,items:[...]}) and the reference
// schema ({schemaVersion:1,name,prompts:[{id,title,body,kind,tags}]}).
// Import accepts either (or a bare array), re-validates in main, skips
// secret-shaped items instead of importing them, and merge-dedupes by
// kind+title+body. A pack never carries profile ids, sessions or macros.
// ---------------------------------------------------------------------------


function promptPackSlug(title, index) {
  const slug = String(title || 'prompt').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return `${slug || 'prompt'}-${index + 1}`;
}

function buildPromptPack(items, exportedAt) {
  // A pack is a shareable file: secret-shaped items never leave in it,
  // matching the web/Android pack export. (Private backups stay faithful.)
  const clean = cleanPrompts(items).filter(
    (item) => !PROMPT_PACK_SECRET_RE.test(item.title + '\n' + item.body));
  const when = exportedAt instanceof Date ? exportedAt : new Date(exportedAt || Date.now());
  const packItems = clean.map((item, i) => ({
    id: promptPackSlug(item.title, i),
    kind: item.kind,
    title: item.title,
    category: item.category || '',
    tags: item.tags || [],
    body: item.body,
  }));
  return {
    app: 'multi-ai-switcher',
    type: 'prompt-pack',
    version: 1,
    schemaVersion: 1,
    name: 'My prompt pack',
    exportedAt: when.toISOString(),
    items: packItems,
    prompts: packItems,
  };
}

/** Validate a parsed pack file. Throws on a wrong/newer shape. */
function parsePromptPack(data) {
  const rawItems = Array.isArray(data) ? data
    : data && Array.isArray(data.items) ? data.items
    : data && Array.isArray(data.prompts) ? data.prompts
    : null;
  if (!rawItems) throw new Error('Not a prompt pack file');
  if (data && !Array.isArray(data)) {
    if (data.type && data.type !== 'prompt-pack') {
      throw new Error('Not a prompt pack file');
    }
    for (const v of [data.version, data.schemaVersion]) {
      if (v !== undefined && v !== 1) {
        throw new Error(Number(v) > 1
          ? 'Prompt pack was made by a newer version of the app'
          : 'Not a prompt pack file');
      }
    }
  }
  let skipped = 0;
  const items = [];
  for (const raw of rawItems.slice(0, 500)) {
    if (!raw || typeof raw.title !== 'string' || !raw.title.trim() ||
        typeof raw.body !== 'string' || !raw.body.trim() ||
        PROMPT_PACK_SECRET_RE.test(raw.body) ||
        PROMPT_PACK_SECRET_RE.test(raw.title)) {
      skipped += 1;
      continue;
    }
    // Reference-schema "macro" items keep their text as a prompt here;
    // desktop keyboard macros are a separate, device-local feature.
    const item = cleanPromptItem({
      kind: raw.kind === 'snippet' ? 'snippet' : 'prompt',
      title: raw.title,
      category: raw.category,
      tags: raw.tags,
      body: raw.body,
      pinned: false,
      favorite: false,
    });
    if (item) items.push(item);
    else skipped += 1;
  }
  if (!items.length) throw new Error('No usable prompts in this pack');
  return { items, skipped };
}

/** Merge imported pack items into the library, dropping duplicates. */
function mergePromptPack(existing, incoming) {
  const current = cleanPrompts(existing);
  const seen = new Set(current.map((x) => `${x.kind}\n${x.title}\n${x.body}`));
  const fresh = [];
  let duplicates = 0;
  for (const item of incoming || []) {
    const key = `${item.kind}\n${item.title}\n${item.body}`;
    if (seen.has(key)) { duplicates += 1; continue; }
    seen.add(key);
    fresh.push(item);
  }
  const prompts = cleanPrompts([...fresh, ...current]).slice(0, 500);
  return { prompts, added: Math.min(fresh.length, prompts.length), duplicates };
}

// ---------------------------------------------------------------------------
// Profile health / session-age reminder. Honest scope: the app cannot see
// whether a site still considers you signed in (it never reads cookies), so
// this reports the age of the profile's isolated session partition and how
// long since it was opened — a nudge to re-check, not an expiry claim.
// ---------------------------------------------------------------------------

function profileHealth(profile, now, reminderDays) {
  const at = Number(now) || Date.now();
  const threshold = SESSION_REMINDER_DAYS.includes(Number(reminderDays))
    ? Number(reminderDays)
    : 90;
  const sessionStart = Math.max(Number(profile.createdAt) || 0, Number(profile.lastClearedAt) || 0);
  const sessionAgeDays = sessionStart ? Math.max(0, Math.floor((at - sessionStart) / DAY_MS)) : null;
  const daysSinceOpened = profile.lastOpenedAt
    ? Math.max(0, Math.floor((at - Number(profile.lastOpenedAt)) / DAY_MS))
    : null;
  let level = 'ok';
  let message = 'Session partition looks fresh.';
  if (!profile.lastOpenedAt) {
    level = 'never-opened';
    message = 'Never opened yet — open it once and sign in on the official site.';
  } else if (threshold > 0 && sessionAgeDays !== null && sessionAgeDays >= threshold) {
    level = 'stale';
    message = `Session partition is ${sessionAgeDays} days old — open it to check you are still signed in, or clear data and sign in fresh.`;
  } else if (daysSinceOpened !== null && daysSinceOpened >= 30) {
    level = 'aging';
    message = `Not opened for ${daysSinceOpened} days — the site may have signed you out by now.`;
  }
  return {
    id: profile.id,
    level,
    needsAttention: level === 'stale' || level === 'aging' || level === 'never-opened',
    sessionAgeDays,
    daysSinceOpened,
    reminderDays: threshold,
    message,
  };
}

// ---------------------------------------------------------------------------
// Wave6 parity helpers (web Wave3 / Android Wave4, ported to desktop):
// ranked multi-word search + recent searches, pinned/sortable vault
// briefs, favorite/sortable prompt library + remembered variables,
// stats insights + CSV, resumable getting-started checklist. Pure and
// local-only; secret-shaped text is never remembered (looksSecret).
// ---------------------------------------------------------------------------

function searchNormalize(text) {
  /* NFKD + strip Latin combining accents only (U+0300–U+036F): Bangla
     vowel signs are combining marks too and must survive. */
  return String(text == null ? '' : text).normalize('NFKD')
    .replace(/[\u0300-\u036f\u200b-\u200d\ufeff]/g, '').toLowerCase();
}
function searchTokens(query) {
  return [...new Set(searchNormalize(query).split(/\s+/).filter(Boolean))].slice(0, 8);
}
function searchScore(fields, query) {
  /* Every query word must match somewhere (AND); title > tags > body,
     word-prefix and exact-title bonuses. Same weights as web/Android. */
  const tokens = searchTokens(query);
  if (!tokens.length) return -1;
  const title = searchNormalize(fields && fields.title);
  const tags = searchNormalize(Array.isArray(fields && fields.tags)
    ? fields.tags.join(' ') : (fields && fields.tags));
  const body = searchNormalize(fields && fields.body);
  const words = (t) => t.split(/[^a-z0-9\u0980-\u09ff]+/).filter(Boolean);
  const titleWords = words(title);
  const tagWords = words(tags);
  let score = 0;
  for (const tok of tokens) {
    let best = 0;
    if (title === tok) best = 120;
    else if (titleWords.some((w) => w.startsWith(tok))) best = 80;
    else if (title.includes(tok)) best = 55;
    if (tagWords.some((w) => w.startsWith(tok))) best = Math.max(best, 45);
    else if (tags.includes(tok)) best = Math.max(best, 30);
    if (body.includes(tok)) best = Math.max(best, 12);
    if (!best) return -1;
    score += best;
  }
  if (tokens.length > 1 && title.includes(tokens.join(' '))) score += 40;
  return score;
}
function searchMatches(text, query) {
  const tokens = searchTokens(query);
  if (!tokens.length) return true;
  const hay = searchNormalize(text);
  return tokens.every((t) => hay.includes(t));
}
function searchSnippet(text, query, radius) {
  const raw = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  const r = Math.max(20, Math.min(160, radius || 60));
  if (raw.length <= r * 2) return raw;
  const hay = searchNormalize(raw);
  let at = -1;
  for (const tok of searchTokens(query)) {
    const i = hay.indexOf(tok);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return raw.slice(0, r * 2).trim() + '…';
  const start = Math.max(0, at - r);
  const end = Math.min(raw.length, at + r);
  return (start > 0 ? '…' : '') + raw.slice(start, end).trim() +
    (end < raw.length ? '…' : '');
}
/** Recent searches: deduped, capped at 8, secret-shaped never stored.
 *  Re-running it on load also purges anything secret-shaped from disk. */
function recentSearchesAdd(list, query) {
  const q = String(query || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const clean = (Array.isArray(list) ? list : [])
    .filter((x) => typeof x === 'string' && x.trim() && !looksSecret(x))
    .map((x) => x.trim().slice(0, 60));
  const deduped = [...new Map(clean.map((x) => [searchNormalize(x), x])).values()];
  if (q.length < 2 || looksSecret(q)) return deduped.slice(0, 8);
  return [q, ...deduped.filter((x) => searchNormalize(x) !== searchNormalize(q))].slice(0, 8);
}
function vaultSortItems(items, mode) {
  const by = {
    newest: (a, b) => (b.at || 0) - (a.at || 0),
    oldest: (a, b) => (a.at || 0) - (b.at || 0),
    title: (a, b) => String(a.title || '').localeCompare(String(b.title || '')),
    largest: (a, b) => String(b.brief || '').length - String(a.brief || '').length,
  };
  const cmp = by[mode] || by.newest;
  return [...(Array.isArray(items) ? items : [])].sort((a, b) =>
    ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || cmp(a, b));
}
function librarySortItems(items, mode) {
  const at = (x) => Number(x.createdAt ?? x.at) || 0;
  const used = (x) => Number(x.lastUsedAt ?? x.lastUsed) || 0;
  const by = {
    used: (a, b) => (used(b) - used(a)) || (at(b) - at(a)),
    copied: (a, b) => ((b.useCount || 0) - (a.useCount || 0)) || (used(b) - used(a)),
    newest: (a, b) => at(b) - at(a),
    title: (a, b) => String(a.title || '').localeCompare(String(b.title || '')),
  };
  const cmp = by[mode] || by.used;
  /* Favorites first (web/Android), then the desktop pin, then the sort. */
  return [...(Array.isArray(items) ? items : [])].sort((a, b) =>
    ((b.favorite ? 1 : 0) - (a.favorite ? 1 : 0)) ||
    ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || cmp(a, b));
}
/** Remembered {{variable}} values: capped, secret-shaped dropped. */
function sanitizeVarMemory(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj).slice(0, 60)) {
    const key = String(k).trim().slice(0, 40);
    const val = String(v == null ? '' : v).slice(0, 200);
    if (!key || !val || looksSecret(key) || looksSecret(val)) continue;
    out[key] = val;
    if (Object.keys(out).length >= 40) break;
  }
  return out;
}
function wordCount(text) {
  const t = String(text == null ? '' : text).trim();
  return t ? t.split(/\s+/).length : 0;
}
const CHECKLIST_STEPS = ['profile', 'open', 'vault', 'prompt', 'search', 'backup'];
function cleanChecklistFlags(flags) {
  const src = flags && typeof flags === 'object' && !Array.isArray(flags) ? flags : {};
  const out = {};
  for (const key of CHECKLIST_STEPS) out[key] = src[key] === true;
  return out;
}
function onboardingProgress(flags) {
  const f = cleanChecklistFlags(flags);
  const done = CHECKLIST_STEPS.filter((k) => f[k]);
  return {
    done: done.length, total: CHECKLIST_STEPS.length,
    pct: Math.round(done.length / CHECKLIST_STEPS.length * 100),
    next: CHECKLIST_STEPS.find((k) => !f[k]) || null,
    complete: done.length === CHECKLIST_STEPS.length,
  };
}
/** Checklist flags: stored flags OR auto-detected from local data, so
 *  progress made before this feature (or on a restored backup) counts. */
function deriveChecklistFlags(data) {
  const stored = cleanChecklistFlags(data && data.flags);
  const profiles = (data && data.profiles) || [];
  const prompts = (data && data.prompts) || [];
  const stats = (data && data.stats) || {};
  return {
    profile: stored.profile || profiles.length > 0,
    open: stored.open || profiles.some((p) => p.lastOpenedAt > 0) ||
      (Number(stats.totalOpens) || 0) > 0,
    vault: stored.vault || ((data && data.vault) || []).length > 0,
    prompt: stored.prompt || prompts.some((x) => (x.useCount || 0) > 0),
    search: stored.search || (Number(stats.searches) || 0) > 0,
    backup: stored.backup,
  };
}
function withChecklistFlag(settings, key) {
  const clean = cleanSettings(settings, DEFAULT_SETTINGS);
  if (CHECKLIST_STEPS.includes(key)) clean.checklistFlags[key] = true;
  return clean;
}

/** Ranked global search across profiles + vault + prompts (local only).
 *  Results carry their score and are best-first; ties keep the
 *  profile → vault → prompt order. */
function globalSearch(data, rawQuery, limit) {
  const query = String(rawQuery || '').trim().slice(0, 120);
  if (!query) return { query, results: [] };
  const max = Math.min(100, Math.max(1, Number(limit) || 50));
  const results = [];
  const push = (score, result) => { if (score >= 0) results.push({ ...result, score }); };
  for (const p of (data && data.profiles) || []) {
    push(searchScore({
      title: p.name,
      tags: [...(p.tags || []), p.group || '', p.service || '',
        p.favorite ? 'favorite' : '', p.pinned ? 'pinned' : ''],
      body: [p.service || '', p.group || '', p.note || ''].join(' '),
    }, query), {
      type: 'profile', id: p.id, title: p.name,
      subtitle: [p.favorite ? '★ favorite' : '', p.service, p.group,
        ...(p.tags || []).map((t) => `#${t}`)].filter(Boolean).join(' · '),
      snippet: p.note ? searchSnippet(p.note, query) : '',
    });
  }
  ((data && data.vault) || []).forEach((item, index) => {
    push(searchScore(
      { title: item.title || 'Brief', tags: [item.from || ''], body: item.brief || '' },
      query), {
      type: 'vault', id: item.id || String(index), index,
      title: (item.pinned ? '★ ' : '') + (item.title || 'Brief'),
      subtitle: item.from || 'Context Vault',
      snippet: searchSnippet(item.brief, query),
    });
  });
  for (const item of (data && data.prompts) || []) {
    push(searchScore({
      title: item.title,
      tags: [...(item.tags || []), item.category || '', item.kind || '',
        item.favorite ? 'favorite' : '', item.pinned ? 'pinned' : ''],
      body: item.body || '',
    }, query), {
      type: item.kind === 'snippet' ? 'snippet' : 'prompt', id: item.id,
      title: (item.favorite ? '★ ' : '') + item.title,
      subtitle: [item.kind, item.category, ...(item.tags || []).map((t) => `#${t}`)]
        .filter(Boolean).join(' · '),
      snippet: searchSnippet(item.body, query),
    });
  }
  results.sort((a, b) => b.score - a.score); // stable: ties keep type order
  return { query, results: results.slice(0, max) };
}

// ---------------------------------------------------------------------------
// Local stats (this device only — no telemetry, nothing leaves the app)
// ---------------------------------------------------------------------------

/** Local calendar day (YYYY-MM-DD) — streaks follow the user's day, not UTC. */
function dayKey(at) {
  const d = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Day number for a YYYY-MM-DD key (UTC arithmetic on the key itself, so
 *  consecutive-day math is exact across DST and month/year boundaries). */
function dayNumber(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Reject impossible dates like 2026-02-31 (Date.UTC would roll over).
  if (new Date(ms).toISOString().slice(0, 10) !== key) return null;
  return Math.floor(ms / DAY_MS);
}

/**
 * Usage streaks from the local daily-open counts. Current streak counts
 * back from today, or from yesterday if today has no open yet (the streak
 * is still alive until the day ends). Pure and local-only.
 */
function usageStreaks(dailyOpens, now) {
  const at = Number(now) || Date.now();
  const days = new Set();
  let opensToday = 0;
  const todayKey = dayKey(at);
  for (const [key, count] of Object.entries(dailyOpens || {})) {
    const n = dayNumber(key);
    if (n !== null && Math.floor(Number(count) || 0) > 0) {
      days.add(n);
      if (key === todayKey) opensToday = Math.floor(Number(count) || 0);
    }
  }
  const sorted = [...days].sort((a, b) => a - b);
  let longestStreak = 0;
  let run = 0;
  let prev = null;
  for (const n of sorted) {
    run = prev !== null && n === prev + 1 ? run + 1 : 1;
    if (run > longestStreak) longestStreak = run;
    prev = n;
  }
  const today = dayNumber(todayKey);
  let currentStreak = 0;
  let anchor = days.has(today) ? today : days.has(today - 1) ? today - 1 : null;
  while (anchor !== null && days.has(anchor)) {
    currentStreak += 1;
    anchor -= 1;
  }
  const last = sorted.length ? sorted[sorted.length - 1] : null;
  return {
    currentStreak,
    longestStreak,
    activeDays: sorted.length,
    activeToday: days.has(today),
    opensToday,
    lastActiveDay: last === null ? '' : new Date(last * DAY_MS).toISOString().slice(0, 10),
  };
}

function cleanStats(input) {
  const src = input && typeof input === 'object' ? input : {};
  const countMap = (value, keyOk) => {
    const out = {};
    if (value && typeof value === 'object') {
      for (const [key, count] of Object.entries(value)) {
        const n = Math.max(0, Math.floor(Number(count) || 0));
        if (n > 0 && keyOk(key)) out[key] = n;
      }
    }
    return out;
  };
  const daily = countMap(src.dailyOpens, (k) => dayNumber(k) !== null);
  const dailySwitches = countMap(src.dailySwitches, (k) => dayNumber(k) !== null);
  // Keep at most the most recent 366 recorded days (a year of streaks).
  const trimmedDaily = {};
  Object.keys(daily).sort().slice(-366).forEach((k) => { trimmedDaily[k] = daily[k]; });
  const trimmedSwitches = {};
  Object.keys(dailySwitches).sort().slice(-366)
    .forEach((k) => { trimmedSwitches[k] = dailySwitches[k]; });
  return {
    totalOpens: Math.max(0, Math.floor(Number(src.totalOpens) || 0)),
    opensByProfile: countMap(src.opensByProfile, (k) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(k)),
    opensByService: countMap(src.opensByService, (k) =>
      Object.prototype.hasOwnProperty.call(SERVICES, k)),
    dailyOpens: trimmedDaily,
    dailySwitches: trimmedSwitches,
    totalSwitches: Math.max(0, Math.floor(Number(src.totalSwitches) || 0)),
    promptUses: Math.max(0, Math.floor(Number(src.promptUses) || 0)),
    vaultSaves: Math.max(0, Math.floor(Number(src.vaultSaves) || 0)),
    searches: Math.max(0, Math.floor(Number(src.searches) || 0)),
    macroUses: Math.max(0, Math.floor(Number(src.macroUses) || 0)),
    firstUsedAt: Number(src.firstUsedAt) || 0,
    lastUsedAt: Number(src.lastUsedAt) || 0,
  };
}

function loadStats() {
  return cleanStats(readJson('stats.json', {}));
}

function saveStats(stats) {
  const clean = cleanStats(stats);
  writeJson('stats.json', clean);
  return clean;
}

/** Pure: returns a new stats object with one profile open recorded. */
function recordOpen(stats, profile, now, isSwitch) {
  const at = Number(now) || Date.now();
  const next = cleanStats(stats);
  next.totalOpens += 1;
  if (profile && profile.id) next.opensByProfile[profile.id] = (next.opensByProfile[profile.id] || 0) + 1;
  if (profile && SERVICES[profile.service]) {
    next.opensByService[profile.service] = (next.opensByService[profile.service] || 0) + 1;
  }
  const key = dayKey(at);
  next.dailyOpens[key] = (next.dailyOpens[key] || 0) + 1;
  if (isSwitch) {
    next.dailySwitches[key] = (next.dailySwitches[key] || 0) + 1;
    next.totalSwitches += 1;
  }
  if (!next.firstUsedAt) next.firstUsedAt = at;
  next.lastUsedAt = at;
  return cleanStats(next);
}

/** Per-day {opens, switches} map from the stored daily counters. */
function perDayStats(stats) {
  const clean = cleanStats(stats);
  const out = {};
  for (const k of Object.keys(clean.dailyOpens)) {
    out[k] = { opens: clean.dailyOpens[k], switches: clean.dailySwitches[k] || 0 };
  }
  for (const k of Object.keys(clean.dailySwitches)) {
    if (!out[k]) out[k] = { opens: 0, switches: clean.dailySwitches[k] };
  }
  return out;
}
/** Insights over per-day counts (web/Android parity): last 7 days vs the
 *  7 before, best day, average per active day, switch rate. Counts only. */
function statsInsights(perDay, last14Keys) {
  const day = (k) => {
    const d = perDay && perDay[k];
    return {
      opens: Math.max(0, Math.floor(Number(d && d.opens) || 0)),
      switches: Math.max(0, Math.floor(Number(d && d.switches) || 0)),
    };
  };
  const keys = Array.isArray(last14Keys) ? last14Keys : [];
  const sum = (ks) => ks.reduce((n, k) => n + day(k).opens, 0);
  const last7 = sum(keys.slice(-7));
  const prev7 = sum(keys.slice(0, Math.max(0, keys.length - 7)));
  let totalOpens = 0;
  let totalSwitches = 0;
  let activeDays = 0;
  let bestDay = { key: null, opens: 0 };
  for (const k of Object.keys(perDay || {})) {
    if (dayNumber(k) === null) continue;
    const d = day(k);
    totalOpens += d.opens;
    totalSwitches += d.switches;
    if (d.opens > 0) activeDays += 1;
    if (d.opens > bestDay.opens) bestDay = { key: k, opens: d.opens };
  }
  return {
    last7, prev7,
    deltaPct: prev7 > 0 ? Math.round((last7 - prev7) / prev7 * 100)
      : (last7 > 0 ? 100 : 0),
    totalOpens, totalSwitches, activeDays, bestDay,
    avgPerActiveDay: activeDays ? Math.round(totalOpens / activeDays * 10) / 10 : 0,
    switchRate: totalOpens
      ? Math.min(100, Math.round(totalSwitches / totalOpens * 100)) : 0,
  };
}
/** Counts-only CSV: date,opens,switches — no profile data, ever. */
function statsCsv(perDay) {
  const rows = ['date,opens,switches'];
  for (const k of Object.keys(perDay || {}).sort()) {
    if (dayNumber(k) === null) continue;
    const d = perDay[k] || {};
    rows.push(k + ',' + Math.max(0, Math.floor(Number(d.opens) || 0)) + ',' +
      Math.max(0, Math.floor(Number(d.switches) || 0)));
  }
  return rows.join('\n') + '\n';
}

function statsSummary(data, now) {
  const at = Number(now) || Date.now();
  const stats = cleanStats(data && data.stats);
  const profiles = (data && data.profiles) || [];
  const todayNum = dayNumber(dayKey(at));
  const opensInLastDays = (days) => {
    let total = 0;
    for (let i = 0; i < days; i++) {
      const key = new Date((todayNum - i) * DAY_MS).toISOString().slice(0, 10);
      total += stats.dailyOpens[key] || 0;
    }
    return total;
  };
  const streaks = usageStreaks(stats.dailyOpens, at);
  const keys14 = Array.from({ length: 14 }, (_, i) =>
    new Date((todayNum - (13 - i)) * DAY_MS).toISOString().slice(0, 10));
  const insights = statsInsights(perDayStats(stats), keys14);
  const byProfile = profiles
    .map((p) => ({ id: p.id, name: p.name, service: p.service, opens: stats.opensByProfile[p.id] || 0 }))
    .sort((a, b) => b.opens - a.opens);
  return {
    totalOpens: stats.totalOpens,
    opensLast7Days: insights.last7,
    opensPrev7Days: insights.prev7,
    opensDeltaPct: insights.deltaPct,
    bestDay: insights.bestDay,
    avgOpensPerActiveDay: insights.avgPerActiveDay,
    switchRate: insights.switchRate,
    totalSwitches: stats.totalSwitches,
    insights,
    opensLast30Days: opensInLastDays(30),
    opensByService: stats.opensByService,
    mostUsedProfile: byProfile.length && byProfile[0].opens > 0 ? byProfile[0] : null,
    byProfile,
    profileCount: profiles.length,
    vaultCount: ((data && data.vault) || []).length,
    promptCount: ((data && data.prompts) || []).filter((p) => p.kind !== 'snippet').length,
    snippetCount: ((data && data.prompts) || []).filter((p) => p.kind === 'snippet').length,
    promptUses: stats.promptUses,
    vaultSaves: stats.vaultSaves,
    searches: stats.searches,
    macroUses: stats.macroUses,
    favoriteCount: profiles.filter((p) => p.favorite).length,
    notedCount: profiles.filter((p) => p.note).length,
    currentStreak: streaks.currentStreak,
    longestStreak: streaks.longestStreak,
    activeDays: streaks.activeDays,
    activeToday: streaks.activeToday,
    opensToday: streaks.opensToday,
    lastActiveDay: streaks.lastActiveDay,
    firstUsedAt: stats.firstUsedAt,
    lastUsedAt: stats.lastUsedAt,
  };
}

// ---------------------------------------------------------------------------
// Keyboard macros (local only). A macro binds one key combo to one app
// action: open a profile, copy a prompt/snippet to the clipboard, or jump
// to a view. Macros NEVER type into a profile page and never carry a URL.
// Combos must include Ctrl/Cmd/Alt (plain typing is never hijacked) and
// cannot shadow the built-in shortcuts or common editing keys.
// ---------------------------------------------------------------------------

const MACRO_ACTIONS = [
  'open-profile', 'copy-prompt', 'home', 'vault', 'prompts',
  'global-search', 'drawer', 'previous', 'cycle',
];
const MACRO_MOD_ORDER = ['ctrl', 'cmd', 'alt', 'shift'];

/** Canonical combo ("ctrl+shift+m") or '' if invalid / not allowed. */
function cleanCombo(raw) {
  const aliases = { control: 'ctrl', command: 'cmd', meta: 'cmd', option: 'alt' };
  const tokens = String(raw || '').toLowerCase().split('+').map((t) => t.trim()).filter(Boolean);
  if (tokens.length < 2) return '';
  const key = tokens[tokens.length - 1];
  const mods = new Set();
  for (const token of tokens.slice(0, -1)) {
    const mod = aliases[token] || token;
    if (!MACRO_MOD_ORDER.includes(mod)) return '';
    mods.add(mod);
  }
  // Require a real modifier so normal typing in a profile page is untouched.
  if (!mods.has('ctrl') && !mods.has('cmd') && !mods.has('alt')) return '';
  if (!(/^[a-z0-9]$/.test(key) || /^f([1-9]|1[0-2])$/.test(key) ||
        [',', '.', '/'].includes(key))) return '';
  const combo = [...MACRO_MOD_ORDER.filter((m) => mods.has(m)), key].join('+');
  return isReservedCombo(combo) ? '' : combo;
}

/** Built-in shortcuts + editing/system keys a macro may never shadow. */
function isReservedCombo(combo) {
  const parts = String(combo || '').split('+');
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const primary = mods.has('ctrl') || mods.has('cmd');
  if (mods.has('alt') && (key === 'f4' || key === 'tab')) return true;
  if (!primary || mods.has('alt')) return false;
  if (!mods.has('shift')) {
    // Ctrl/Cmd+1-9, K, B, N are built in; the rest are editing/browser keys.
    return /^[1-9]$/.test(key) ||
      ['k', 'b', 'n', 'c', 'v', 'x', 'a', 'z', 'y', 's', 'f', 'p', 'w', 't',
       'r', 'q', 'l', 'd', 'o', 'u', 'i'].includes(key);
  }
  // Ctrl/Cmd+Shift+K/V/P/H are built in.
  return ['k', 'v', 'p', 'h'].includes(key);
}

function cleanMacro(x, now) {
  if (!x || typeof x !== 'object') return null;
  const combo = cleanCombo(x.combo);
  if (!combo || !MACRO_ACTIONS.includes(x.action)) return null;
  const needsTarget = x.action === 'open-profile' || x.action === 'copy-prompt';
  const targetId = needsTarget && typeof x.targetId === 'string' &&
    /^[a-z0-9][a-z0-9-]{0,63}$/.test(x.targetId) ? x.targetId : '';
  if (needsTarget && !targetId) return null;
  const id = typeof x.id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x.id)
    ? x.id
    : crypto.randomUUID().replace(/[^a-z0-9-]/gi, '').toLowerCase();
  const at = Number(now) || Date.now();
  return {
    id,
    name: String(x.name || 'Macro').trim().slice(0, 60) || 'Macro',
    combo,
    action: x.action,
    targetId,
    enabled: x.enabled !== false,
    createdAt: Number(x.createdAt) || at,
    updatedAt: Number(x.updatedAt) || at,
    useCount: Math.max(0, Math.floor(Number(x.useCount) || 0)),
    lastUsedAt: Number(x.lastUsedAt) || 0,
  };
}

/** Allowlist-copy macros; first macro wins a combo, extras drop. Max 50. */
function cleanMacros(items, now) {
  if (!Array.isArray(items)) return [];
  const seenIds = new Set();
  const seenCombos = new Set();
  const out = [];
  for (const raw of items) {
    const item = cleanMacro(raw, now);
    if (item && !seenIds.has(item.id) && !seenCombos.has(item.combo)) {
      seenIds.add(item.id);
      seenCombos.add(item.combo);
      out.push(item);
      if (out.length >= 50) break;
    }
  }
  return out;
}

function loadMacros() {
  if (!macrosCache) macrosCache = cleanMacros(readJson('macros.json', []));
  return macrosCache;
}

function saveMacros(items) {
  macrosCache = cleanMacros(items);
  writeJson('macros.json', macrosCache);
  return macrosCache;
}

/** Pure: Electron before-input-event payload -> matching enabled macro. */
function macroForInput(macros, input) {
  if (!input || input.type !== 'keyDown') return null;
  const key = String(input.key || '').toLowerCase();
  if (!key || ['control', 'meta', 'alt', 'shift'].includes(key)) return null;
  const mods = [];
  if (input.control) mods.push('ctrl');
  if (input.meta) mods.push('cmd');
  if (input.alt) mods.push('alt');
  if (input.shift) mods.push('shift');
  if (!mods.length) return null;
  const combo = cleanCombo([...mods, key].join('+'));
  if (!combo) return null;
  return cleanMacros(macros).find((m) => m.enabled && m.combo === combo) || null;
}

// ---------------------------------------------------------------------------
// Update check (check + notify only; never downloads or installs)
// ---------------------------------------------------------------------------

function parseVersion(raw) {
  const m = String(raw || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!m) return null;
  return { parts: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' };
}

/** -1 / 0 / 1, or null if either side is unparseable. */
function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return null;
  for (let i = 0; i < 3; i++) {
    if (va.parts[i] !== vb.parts[i]) return va.parts[i] < vb.parts[i] ? -1 : 1;
  }
  if (va.pre === vb.pre) return 0;
  if (!va.pre) return 1; // release > prerelease
  if (!vb.pre) return -1;
  return va.pre < vb.pre ? -1 : 1;
}

/** Only ever hand the system browser a github.com https URL for this repo. */
function sanitizeReleaseUrl(rawUrl) {
  try {
    const url = new URL(String(rawUrl || ''));
    if (url.protocol !== 'https:' || url.hostname !== 'github.com') return UPDATE_RELEASES_URL;
    if (!url.pathname.toLowerCase().startsWith(`/${UPDATE_REPO.toLowerCase()}/`)) {
      return UPDATE_RELEASES_URL;
    }
    return url.toString();
  } catch {
    return UPDATE_RELEASES_URL;
  }
}

/**
 * Turn a GitHub "latest release" payload (or an HTTP status) into a calm,
 * user-facing result. 404 = repo/release not published yet: that is a
 * normal state, not an error to alarm anyone with.
 */
function evaluateRelease(payload, currentVersion, httpStatus) {
  const base = {
    currentVersion: String(currentVersion || ''),
    latestVersion: null,
    releaseName: '',
    publishedAt: '',
    url: UPDATE_RELEASES_URL,
    checkedAt: Date.now(),
  };
  if (httpStatus === 404) {
    return { ...base, status: 'no-releases',
      message: 'No published GitHub release found yet — nothing to update to.' };
  }
  if (httpStatus && httpStatus !== 200) {
    return { ...base, status: 'unavailable',
      message: `Update check unavailable right now (GitHub answered ${httpStatus}).` };
  }
  const tag = payload && (payload.tag_name || payload.name);
  const latest = parseVersion(tag);
  if (!latest) {
    return { ...base, status: 'no-releases',
      message: 'No published GitHub release found yet — nothing to update to.' };
  }
  const latestVersion = latest.parts.join('.') + (latest.pre ? `-${latest.pre}` : '');
  const cmp = compareVersions(latestVersion, currentVersion);
  const filled = {
    ...base,
    latestVersion,
    releaseName: String((payload && payload.name) || tag || '').slice(0, 120),
    publishedAt: String((payload && payload.published_at) || '').slice(0, 40),
    url: sanitizeReleaseUrl(payload && payload.html_url),
  };
  if (cmp !== null && cmp > 0) {
    return { ...filled, status: 'update-available',
      message: `Version ${latestVersion} is available (you have ${currentVersion}). ` +
        'Nothing was downloaded — open the release page and install it yourself when ready.' };
  }
  return { ...filled, status: 'up-to-date',
    message: `You are on the latest published version (${currentVersion}).` };
}

/** One read-only GET; resolves (never rejects) with an evaluateRelease result. */
function fetchLatestRelease(currentVersion) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    const offline = () => done({
      status: 'offline', currentVersion: String(currentVersion || ''),
      latestVersion: null, releaseName: '', publishedAt: '',
      url: UPDATE_RELEASES_URL, checkedAt: Date.now(),
      message: 'Could not reach GitHub — you may be offline. No update was downloaded.',
    });
    let req;
    try {
      req = https.get(
        `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `multi-ai-switcher/${currentVersion || 'unknown'}`,
          },
          timeout: 8000,
        },
        (res) => {
          const chunks = [];
          let size = 0;
          res.on('data', (chunk) => {
            size += chunk.length;
            if (size > 512 * 1024) req.destroy();
            else chunks.push(chunk);
          });
          res.on('end', () => {
            if (res.statusCode !== 200) {
              done(evaluateRelease(null, currentVersion, res.statusCode));
              return;
            }
            try {
              done(evaluateRelease(JSON.parse(Buffer.concat(chunks).toString('utf8')), currentVersion, 200));
            } catch {
              done(evaluateRelease(null, currentVersion, 502));
            }
          });
        }
      );
    } catch {
      offline();
      return;
    }
    req.on('timeout', () => { req.destroy(); offline(); });
    req.on('error', offline);
  });
}

// ---------------------------------------------------------------------------
// Settings (accent / onboarding / accessibility / recent) — no secrets
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS = {
  accent: 'mint',
  customAccent: '#7fc7a5',
  fontScale: 100,
  compact: false,
  onboarded: false,
  reduceMotion: false,
  largeText: false,
  recentIds: [],
  sessionReminderDays: 90,
  minimizeToTray: false,
  checkUpdatesOnLaunch: true,
  dismissedUpdateVersion: '',
  lastUpdateCheckAt: 0,
  language: 'en', // 'en' | 'bn' — English unless the user picks Bangla
  autoLaunch: false, // start at login; OFF by default, explicit opt-in only
  // Wave6 device-local state (never in backups — see buildBackup):
  recentSearches: [], // capped, secret-shaped queries never stored
  promptVarMemory: {}, // remembered {{variable}} values, secret-shaped dropped
  checklistFlags: {}, // getting-started progress (auto-detected too)
  checklistDismissed: false,
  vaultSort: 'newest',
  librarySort: 'used',
  libraryFavOnly: false,
};
/** Settings keys that stay on this device and never enter a backup. */
const DEVICE_LOCAL_SETTINGS = [
  'recentSearches', 'promptVarMemory', 'checklistFlags',
  'checklistDismissed', 'vaultSort', 'librarySort', 'libraryFavOnly',
];

/** A custom accent is exactly one #rrggbb colour — nothing else reaches CSS. */
function cleanCustomAccent(value) {
  const hex = String(value || '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(hex) ? hex : '#7fc7a5';
}

/** Allowlist-copy settings; unknown keys and bad values fall back. */
function cleanSettings(input, base) {
  const src = input && typeof input === 'object' ? input : {};
  const prev = base && typeof base === 'object' ? base : DEFAULT_SETTINGS;
  const pick = (key) => (key in src ? src[key] : prev[key]);
  const accent = pick('accent');
  const recent = pick('recentIds');
  const fontScale = Number(pick('fontScale'));
  const reminder = Number(pick('sessionReminderDays'));
  const dismissed = String(pick('dismissedUpdateVersion') || '');
  return {
    accent: ACCENTS.includes(accent) ? accent : 'mint',
    customAccent: cleanCustomAccent(pick('customAccent')),
    fontScale: FONT_SCALES.includes(fontScale) ? fontScale : 100,
    compact: Boolean(pick('compact')),
    onboarded: Boolean(pick('onboarded')),
    reduceMotion: Boolean(pick('reduceMotion')),
    largeText: Boolean(pick('largeText')),
    recentIds: Array.isArray(recent)
      ? [...new Set(recent.filter((id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id)))].slice(0, 20)
      : [],
    sessionReminderDays: SESSION_REMINDER_DAYS.includes(reminder) ? reminder : 90,
    minimizeToTray: Boolean(pick('minimizeToTray')),
    checkUpdatesOnLaunch: pick('checkUpdatesOnLaunch') !== false,
    dismissedUpdateVersion: parseVersion(dismissed) ? dismissed.replace(/^v/i, '') : '',
    lastUpdateCheckAt: Number(pick('lastUpdateCheckAt')) || 0,
    language: LANGUAGES.includes(pick('language')) ? pick('language') : 'en',
    autoLaunch: Boolean(pick('autoLaunch')),
    recentSearches: recentSearchesAdd(pick('recentSearches'), ''),
    promptVarMemory: sanitizeVarMemory(pick('promptVarMemory')),
    checklistFlags: cleanChecklistFlags(pick('checklistFlags')),
    checklistDismissed: Boolean(pick('checklistDismissed')),
    vaultSort: VAULT_SORTS.includes(pick('vaultSort')) ? pick('vaultSort') : 'newest',
    librarySort: LIBRARY_SORTS.includes(pick('librarySort')) ? pick('librarySort') : 'used',
    libraryFavOnly: Boolean(pick('libraryFavOnly')),
  };
}

/**
 * Auto-launch (login item), platform-honest:
 * - Windows/macOS packaged builds: Electron's setLoginItemSettings works.
 * - Linux: Electron has no login-item API there, so we say so instead of
 *   pretending — the user can add a desktop autostart entry themselves.
 * - Unpackaged/dev runs: a login item would point at the Electron binary,
 *   not this app, so it is never applied.
 */
function autoLaunchSupport(platform, isPackaged) {
  const packaged = Boolean(isPackaged);
  if (platform === 'win32' || platform === 'darwin') {
    return {
      supported: packaged,
      platform,
      packaged,
      reason: packaged ? '' :
        'Auto-launch only applies in the installed app, not a dev run.',
    };
  }
  return {
    supported: false,
    platform,
    packaged,
    reason: 'This platform has no login-item setting the app can use ' +
      '(on Linux, add Multi AI Switcher to your desktop autostart apps instead).',
  };
}

/** Desired (setting) vs actual (OS login item) — they can differ if the
 *  user changed it in OS settings; we report both and never silently
 *  re-force it at startup. */
function autoLaunchStatus(settings) {
  const support = autoLaunchSupport(
    process.platform, app ? app.isPackaged : false);
  let actual = null;
  if (support.supported && app) {
    try { actual = Boolean(app.getLoginItemSettings().openAtLogin); } catch { actual = null; }
  }
  const desired = Boolean(settings && settings.autoLaunch);
  return { ...support, desired, actual, inSync: actual === null ? null : actual === desired };
}

/** Apply an explicit user toggle. Returns the honest resulting status. */
function applyAutoLaunch(enabled) {
  const support = autoLaunchSupport(
    process.platform, app ? app.isPackaged : false);
  if (support.supported && app) {
    try { app.setLoginItemSettings({ openAtLogin: Boolean(enabled) }); } catch { /* status reports it */ }
  }
  return autoLaunchStatus({ autoLaunch: Boolean(enabled) });
}

function loadSettings() {
  return cleanSettings(readJson('settings.json', {}), DEFAULT_SETTINGS);
}

function saveSettings(settings) {
  const clean = cleanSettings(settings, DEFAULT_SETTINGS);
  writeJson('settings.json', clean);
  return clean;
}

// ---------------------------------------------------------------------------
// Backup export / import — profile metadata + vault + settings ONLY.
// No cookies, sessions, passwords or tokens exist in this app to export;
// imported profiles get fresh ids, so they start with empty partitions
// and the user signs in again on the official site.
// ---------------------------------------------------------------------------

function buildBackup(profiles, vault, settings, prompts, macros) {
  const exportedProfiles = (profiles || []).filter(isValidStoredProfile);
  const exportedPrompts = cleanPrompts(prompts);
  const promptIds = new Set(exportedPrompts.map((p) => p.id));
  // Macros: profile targets become an index into the exported profile list
  // (profile ids name session partitions and never leave the device);
  // prompt targets keep their id (prompts carry no session). Macros whose
  // target is not in this backup are dropped, not exported dangling.
  const exportedMacros = cleanMacros(macros).flatMap((m) => {
    const base = { name: m.name, combo: m.combo, action: m.action, enabled: m.enabled };
    if (m.action === 'open-profile') {
      const targetIndex = exportedProfiles.findIndex((p) => p.id === m.targetId);
      return targetIndex >= 0 ? [{ ...base, targetIndex }] : [];
    }
    if (m.action === 'copy-prompt') {
      return promptIds.has(m.targetId) ? [{ ...base, targetId: m.targetId }] : [];
    }
    return [base];
  });
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    note: 'Metadata (including profile notes/favorites) + Context Vault + prompt library + keyboard macros only. No passwords, cookies or sessions — sign in again on each official site after importing.',
    profiles: exportedProfiles.map((p) => {
      const n = normalizeProfile(p);
      delete n.id; // ids name session partitions; never carry them across
      return n;
    }),
    // Vault ids are local-only too; version history travels with the brief.
    vault: cleanVaultItems(vault).map((item) => {
      const copy = { ...item };
      delete copy.id;
      return copy;
    }),
    // Optional fields: older builds ignore them, newer builds restore them.
    prompts: exportedPrompts,
    macros: exportedMacros,
    settings: (() => {
      const clean = cleanSettings(settings, DEFAULT_SETTINGS);
      for (const key of DEVICE_LOCAL_SETTINGS) delete clean[key];
      return clean;
    })(),
  };
}

/** Validate + sanitize an imported backup. Throws on a wrong shape. */
function sanitizeBackup(data) {
  if (!data || typeof data !== 'object' || data.kind !== BACKUP_KIND) {
    throw new Error('Not a Multi AI Switcher backup file');
  }
  if (Number(data.version) > BACKUP_VERSION) {
    throw new Error('Backup was made by a newer version of the app');
  }
  // Keep positions (null for dropped entries) so macro targetIndex values
  // still point at the profile they meant in the exported list.
  const profilesByIndex = (Array.isArray(data.profiles) ? data.profiles : [])
    .slice(0, 200)
    .map((p) => {
      if (!p || typeof p.name !== 'string' || !p.name.trim() ||
          !Object.prototype.hasOwnProperty.call(SERVICES, p.service)) return null;
      return normalizeProfile({
        id: crypto.randomUUID().replace(/[^a-z0-9-]/gi, '').toLowerCase(),
        name: p.name,
        service: p.service,
        group: p.group,
        tags: p.tags,
        pinned: p.pinned,
        favorite: p.favorite,
        note: p.note,
        createdAt: p.createdAt,
        lastOpenedAt: 0,
        lastClearedAt: Date.now(), // fresh empty partition on this device
      });
    });
  const profiles = profilesByIndex.filter(Boolean);
  const importedPrompts = cleanPrompts(data.prompts);
  const promptIds = new Set(importedPrompts.map((p) => p.id));
  // Rebind macro targets to the freshly minted profile ids / imported
  // prompts; a macro whose target did not survive import is dropped.
  const macros = cleanMacros((Array.isArray(data.macros) ? data.macros : []).flatMap((m) => {
    if (!m || typeof m !== 'object') return [];
    if (m.action === 'open-profile') {
      const target = profilesByIndex[Number(m.targetIndex)];
      return target ? [{ ...m, targetId: target.id }] : [];
    }
    if (m.action === 'copy-prompt') {
      return promptIds.has(m.targetId) ? [m] : [];
    }
    return [m];
  }));
  const settings = cleanSettings(data.settings, DEFAULT_SETTINGS);
  for (const key of DEVICE_LOCAL_SETTINGS) delete settings[key];
  return {
    profiles,
    vault: cleanVaultItems(data.vault),
    prompts: importedPrompts,
    macros,
    settings,
  };
}

// ---------------------------------------------------------------------------
// Allowlist
// ---------------------------------------------------------------------------

function isAllowedUrl(service, rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  // Embedded credentials (https://official@evil/ is already caught by the
  // host check; https://user:pass@official/ must not load either) and
  // non-standard ports are never part of an official login URL.
  if (url.username || url.password || url.port) return false;
  const hosts = Object.prototype.hasOwnProperty.call(SERVICES, service)
    ? SERVICES[service].hosts : [];
  return hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
}

function openExternalIfHttps(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      shell.openExternal(url.toString());
    }
  } catch {
    /* ignore malformed URLs */
  }
}

// ---------------------------------------------------------------------------
// Profile sessions / views
// ---------------------------------------------------------------------------

function partitionFor(profileId) {
  return `persist:profile-${profileId}`;
}

function configureSession(profile) {
  const ses = session.fromPartition(partitionFor(profile.id));

  // Present as plain Chromium (drop the Electron/app tokens). Some official
  // sign-in pages reject embedded-browser user agents outright; this does not
  // guarantee sign-in works — see "Honest limits" in the README.
  const ua = ses
    .getUserAgent()
    .replace(/\sElectron\/[\d.]+/i, '')
    .replace(/\smulti-ai-switcher\/[\d.]+/i, '');
  ses.setUserAgent(ua);

  // Deny device permissions by default; allow microphone/camera only to the
  // profile's own allowlisted official origin (e.g. voice input).
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const origin = (details && details.requestingUrl) || webContents.getURL();
    callback(permission === 'media' && isAllowedUrl(profile.service, origin));
  });
  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    return permission === 'media' && isAllowedUrl(profile.service, requestingOrigin || '');
  });

  return ses;
}

function guardNavigation(profile, webContents) {
  webContents.on('will-navigate', (event, url) => {
    if (!isAllowedUrl(profile.service, url)) {
      event.preventDefault();
      openExternalIfHttps(url);
    }
  });
  webContents.on('will-redirect', (event, url) => {
    if (!isAllowedUrl(profile.service, url)) {
      // Block only: a server redirect has no user gesture, so it must
      // never pop the system browser open on an attacker-chosen URL.
      event.preventDefault();
    }
  });
  webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedUrl(profile.service, url)) {
      // Keep official popups (e.g. login) inside the same isolated profile.
      webContents.loadURL(url);
    } else {
      openExternalIfHttps(url);
    }
    return { action: 'deny' };
  });
  attachShortcuts(webContents);
}

function createProfileView(profile) {
  const ses = configureSession(profile);
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // No preload: official pages get zero access to this app.
    },
  });
  view.setBackgroundColor('#0b0b0b');
  guardNavigation(profile, view.webContents);
  view.webContents.loadURL(SERVICES[profile.service].url);
  profileViews.set(profile.id, view);
  mainWindow.contentView.addChildView(view);
  return view;
}

function destroyProfileView(profileId) {
  const view = profileViews.get(profileId);
  const idx = viewRecency.indexOf(profileId);
  if (idx >= 0) viewRecency.splice(idx, 1);
  if (!view) return;
  profileViews.delete(profileId);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.removeChildView(view);
  }
  if (!view.webContents.isDestroyed()) view.webContents.close();
}

async function clearProfileData(profileId) {
  destroyProfileView(profileId);
  const ses = session.fromPartition(partitionFor(profileId));
  await ses.clearStorageData();
  await ses.clearCache();
}

function layoutProfileViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { width, height } = mainWindow.getContentBounds();
  for (const [id, view] of profileViews) {
    const visible = id === activeProfileId && !overlayOpen;
    // Only touch visibility/throttling when it actually changes (resize
    // fires layout constantly; bounds are the only per-resize work).
    if (view._masVisible !== visible) {
      view._masVisible = visible;
      view.setVisible(visible);
      // Hidden profile pages throttle timers/animation; visible runs full.
      if (!view.webContents.isDestroyed()) view.webContents.setBackgroundThrottling(!visible);
    }
    if (visible) {
      view.setBounds({ x: 0, y: TOPBAR_HEIGHT, width, height: Math.max(0, height - TOPBAR_HEIGHT) });
    }
  }
}

/** Pure LRU pick: least-recently-shown live view that is not active,
 *  or null when at/under the cap. Views are created lazily on first open
 *  only — favorites/macros/drawer never preload a profile page. */
function pickEvictionVictim(recency, liveIds, activeId, maxLive) {
  const live = new Set(liveIds || []);
  if (live.size <= (Number(maxLive) || MAX_LIVE_VIEWS)) return null;
  return (recency || []).find((id) => live.has(id) && id !== activeId) || null;
}

/** Keep at most MAX_LIVE_VIEWS alive; evict least-recently-shown hidden ones. */
function evictStaleViews() {
  let victim;
  while ((victim = pickEvictionVictim(
    viewRecency, [...profileViews.keys()], activeProfileId, MAX_LIVE_VIEWS))) {
    destroyProfileView(victim);
  }
}

function showProfile(profile) {
  activeProfileId = profile.id;
  overlayOpen = false;
  // Lazy creation: a view (and its network load) exists only after the
  // profile is actually opened for the first time.
  if (!profileViews.has(profile.id)) createProfileView(profile);
  const idx = viewRecency.indexOf(profile.id);
  if (idx >= 0) viewRecency.splice(idx, 1);
  viewRecency.push(profile.id);
  evictStaleViews();
  layoutProfileViews();
  if (mainWindow) mainWindow.setTitle(`${profile.name} — Multi AI Switcher`);
  refreshMenus();
}

function hideProfileView() {
  overlayOpen = true;
  layoutProfileViews();
}

// ---------------------------------------------------------------------------
// Keyboard shortcuts (handled in main so they also work while a profile
// page has focus; the renderer owns cycle/recent ordering):
//   Ctrl/Cmd+1..9 switch · Ctrl+Tab / Ctrl+Shift+Tab cycle recent
//   Ctrl/Cmd+` previous · Ctrl/Cmd+K profile search · Ctrl/Cmd+B drawer
//   Ctrl/Cmd+Shift+K global search (profiles+vault+prompts)
//   Ctrl/Cmd+Shift+V vault · Ctrl/Cmd+Shift+P prompt library
//   Ctrl/Cmd+Shift+H home · Ctrl/Cmd+N new profile
// ---------------------------------------------------------------------------

/** Pure input -> shortcut payload mapping (unit-tested). */
function shortcutForInput(input, platform) {
  if (!input || input.type !== 'keyDown') return null;
  const key = String(input.key || '').toLowerCase();
  // Cmd+Tab is the macOS app switcher and never reaches us; Ctrl+Tab does.
  const mod = key === 'tab' ? input.control : platform === 'darwin' ? input.meta : input.control;
  if (!mod || input.alt) return null;
  if (/^[1-9]$/.test(key) && !input.shift) return { type: 'switch', index: Number(key) - 1 };
  if (key === 'tab') return { type: 'cycle', direction: input.shift ? -1 : 1 };
  if (key === '`' && !input.shift) return { type: 'previous' };
  if (key === 'k') return input.shift ? { type: 'global-search' } : { type: 'search' };
  if (key === 'b' && !input.shift) return { type: 'drawer' };
  if (key === 'v' && input.shift) return { type: 'vault' };
  if (key === 'p' && input.shift) return { type: 'prompts' };
  if (key === 'h' && input.shift) return { type: 'home' };
  if (key === 'n' && !input.shift) return { type: 'new-profile' };
  return null;
}

function attachShortcuts(webContents) {
  webContents.on('before-input-event', (event, input) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // Recording a macro combo in the shell: let the keypress reach the
    // renderer instead of firing the shortcut/macro it would match.
    if (Date.now() < macroRecordingUntil &&
        webContents === mainWindow.webContents) return;
    // Built-in shortcuts first; user macros can never shadow them
    // (cleanCombo rejects those combos at save time too).
    const payload = shortcutForInput(input, process.platform);
    if (payload) {
      event.preventDefault();
      mainWindow.webContents.send('mas:shortcut', payload);
      return;
    }
    let macro = null;
    try { macro = macroForInput(loadMacros(), input); } catch { macro = null; }
    if (macro) {
      event.preventDefault();
      mainWindow.webContents.send('mas:shortcut', { type: 'macro', macroId: macro.id });
    }
  });
}

// ---------------------------------------------------------------------------
// App menu + system tray. Both are built from pure template builders (the
// click handlers are injected) so their structure is unit-testable without
// Electron. Menu/tray clicks send an action to the shell renderer, which
// owns view state; main never lets a menu supply a URL.
// ---------------------------------------------------------------------------

const isMac = () => process.platform === 'darwin';
const modKey = () => (isMac() ? 'Cmd' : 'Ctrl');

function buildProfileMenuItems(profiles, activeId, onAction) {
  const list = (profiles || []).filter(isValidStoredProfile);
  if (!list.length) return [{ label: 'No profiles yet', enabled: false }];
  return list.map((p, i) => ({
    label: `${p.name} (${p.service})`,
    type: 'checkbox',
    checked: p.id === activeId,
    ...(i < 9 ? { accelerator: `${modKey()}+${i + 1}` } : {}),
    click: () => onAction({ type: 'open-profile', id: p.id }),
  }));
}

function buildAppMenuTemplate(profiles, activeId, onAction) {
  const mod = modKey();
  const template = [];
  if (isMac()) {
    template.push({
      label: app && app.name ? app.name : 'Multi AI Switcher',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Check for Updates…', click: () => onAction({ type: 'check-updates' }) },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit Multi AI Switcher', accelerator: 'Cmd+Q', click: () => onAction({ type: 'quit' }) },
      ],
    });
  }
  template.push(
    {
      label: 'Profiles',
      submenu: [
        ...buildProfileMenuItems(profiles, activeId, onAction),
        { type: 'separator' },
        { label: 'All Profiles (Home)', accelerator: `${mod}+Shift+H`, click: () => onAction({ type: 'home' }) },
        { label: 'New Profile…', accelerator: `${mod}+N`, click: () => onAction({ type: 'new-profile' }) },
        { label: 'Switch Menu', accelerator: `${mod}+B`, click: () => onAction({ type: 'drawer' }) },
        { label: 'Search Profiles', accelerator: `${mod}+K`, click: () => onAction({ type: 'search' }) },
        { type: 'separator' },
        ...(isMac()
          ? []
          : [{ label: 'Quit', accelerator: 'Ctrl+Q', click: () => onAction({ type: 'quit' }) }]),
      ],
    },
    {
      label: 'Library',
      submenu: [
        { label: 'Context Vault', accelerator: `${mod}+Shift+V`, click: () => onAction({ type: 'vault' }) },
        { label: 'Prompt Library', accelerator: `${mod}+Shift+P`, click: () => onAction({ type: 'prompts' }) },
        { label: 'Global Search…', accelerator: `${mod}+Shift+K`, click: () => onAction({ type: 'global-search' }) },
        { type: 'separator' },
        { label: 'Export Vault as Markdown', click: () => onAction({ type: 'export-vault-markdown' }) },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Keyboard Shortcuts', click: () => onAction({ type: 'shortcuts-help' }) },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Check for Updates…', click: () => onAction({ type: 'check-updates' }) },
        { label: 'Open GitHub Releases Page', click: () => onAction({ type: 'open-releases' }) },
        { type: 'separator' },
        { label: 'No passwords in this app — sign in on official sites only', enabled: false },
      ],
    }
  );
  return template;
}

function buildTrayMenuTemplate(profiles, activeId, onAction) {
  return [
    { label: 'Show / Hide Multi AI Switcher', click: () => onAction({ type: 'toggle-window' }) },
    { type: 'separator' },
    { label: 'Switch Profile', submenu: buildProfileMenuItems(profiles, activeId, onAction) },
    { label: 'All Profiles (Home)', click: () => onAction({ type: 'home' }) },
    { label: 'Context Vault', click: () => onAction({ type: 'vault' }) },
    { label: 'Prompt Library', click: () => onAction({ type: 'prompts' }) },
    { label: 'Global Search…', click: () => onAction({ type: 'global-search' }) },
    { type: 'separator' },
    { label: 'Check for Updates…', click: () => onAction({ type: 'check-updates' }) },
    { label: 'Quit', click: () => onAction({ type: 'quit' }) },
  ];
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** Route a menu/tray action: quit/toggle handled here, the rest go to the
 *  shell renderer (queued until it has loaded, so early clicks still land). */
function dispatchMenuAction(action) {
  if (!action || typeof action.type !== 'string') return;
  if (action.type === 'quit') {
    isQuitting = true;
    if (app) app.quit();
    return;
  }
  if (action.type === 'toggle-window') {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      showMainWindow();
    }
    return;
  }
  if (action.type === 'open-releases') {
    shell.openExternal(UPDATE_RELEASES_URL);
    return;
  }
  showMainWindow();
  if (mainWindow && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('mas:menu-action', action);
  } else {
    pendingMenuAction = action;
  }
}

/** Rebuild app menu + tray menu from current profiles/active state. */
function refreshMenus() {
  if (!Menu) return;
  let profiles = [];
  try { profiles = loadProfiles(); } catch { profiles = []; }
  try {
    Menu.setApplicationMenu(Menu.buildFromTemplate(
      buildAppMenuTemplate(profiles, activeProfileId, dispatchMenuAction)));
  } catch { /* menu is a convenience; never let it break the app */ }
  if (tray) {
    try {
      tray.setContextMenu(Menu.buildFromTemplate(
        buildTrayMenuTemplate(profiles, activeProfileId, dispatchMenuAction)));
      const active = profiles.find((p) => p.id === activeProfileId);
      tray.setToolTip(active
        ? `Multi AI Switcher — ${active.name} (${active.service})`
        : 'Multi AI Switcher');
    } catch { /* tray is a convenience too */ }
  }
}

function createTray() {
  if (!Tray || tray) return;
  try {
    let icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
    if (!icon.isEmpty()) icon = icon.resize({ width: 18, height: 18 });
    tray = new Tray(icon);
    tray.setToolTip('Multi AI Switcher');
    tray.on('click', () => dispatchMenuAction({ type: 'toggle-window' }));
    tray.on('double-click', () => showMainWindow());
  } catch {
    tray = null; // no tray on this desktop — app still works normally
  }
  refreshMenus();
}

/** Check GitHub releases once; notify (never download/install) if newer. */
async function checkForUpdates(options) {
  const notify = Boolean(options && options.notify);
  const current = app ? app.getVersion() : '0.0.0';
  const result = await fetchLatestRelease(current);
  lastUpdateResult = result;
  try {
    const settings = loadSettings();
    settings.lastUpdateCheckAt = result.checkedAt;
    saveSettings(settings);
  } catch { /* a failed timestamp write must not fail the check */ }
  if (notify && result.status === 'update-available') {
    const dismissed = (() => {
      try { return loadSettings().dismissedUpdateVersion; } catch { return ''; }
    })();
    if (dismissed !== result.latestVersion) {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
        mainWindow.webContents.send('mas:menu-action', { type: 'update-available', result });
      }
      try {
        if (Notification && Notification.isSupported()) {
          const note = new Notification({
            title: 'Multi AI Switcher update available',
            body: `Version ${result.latestVersion} is out (you have ${result.currentVersion}). ` +
              'Nothing was downloaded — open the app to see the release page.',
          });
          note.on('click', () => showMainWindow());
          note.show();
        }
      } catch { /* notifications are best-effort */ }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 560,
    backgroundColor: '#0b0b0b', // matte black, matches the renderer (no white flash)
    title: 'Multi AI Switcher',
    autoHideMenuBar: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  // The shell renderer is local-only: it may never navigate away or open windows.
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfHttps(url);
    return { action: 'deny' };
  });
  attachShortcuts(mainWindow.webContents);
  mainWindow.on('resize', layoutProfileViews);
  // Optional minimize-to-tray: closing hides to the tray instead of quitting
  // (tray/menu Quit still really quits). Off by default.
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    let minimize = false;
    try { minimize = Boolean(loadSettings().minimizeToTray); } catch { minimize = false; }
    if (minimize && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingMenuAction && mainWindow && !mainWindow.isDestroyed()) {
      const action = pendingMenuAction;
      pendingMenuAction = null;
      mainWindow.webContents.send('mas:menu-action', action);
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    profileViews.clear();
    viewRecency.length = 0;
    activeProfileId = null;
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

// ---------------------------------------------------------------------------
// IPC (shell renderer only; every argument is validated here)
// ---------------------------------------------------------------------------

function assertShellSender(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error('Rejected IPC from unknown sender');
  }
}

function cleanName(name) {
  const cleaned = String(name || '').trim().slice(0, 60);
  if (!cleaned) throw new Error('Profile name is required');
  return cleaned;
}

function cleanService(service) {
  if (!Object.prototype.hasOwnProperty.call(SERVICES, service)) {
    throw new Error('Unknown service');
  }
  return service;
}

function findProfile(profiles, id) {
  const profile = profiles.find((p) => p.id === id);
  if (!profile) throw new Error('Profile not found');
  return profile;
}

function registerIpc() {
  const flagChecklist = (key) => {
    try { saveSettings(withChecklistFlag(loadSettings(), key)); } catch { /* advisory */ }
  };
  ipcMain.handle('mas:list-profiles', (event) => {
    assertShellSender(event);
    return loadProfiles();
  });

  ipcMain.handle('mas:add-profile', (event, input) => {
    assertShellSender(event);
    const profiles = loadProfiles();
    const profile = normalizeProfile({
      id: crypto.randomUUID().replace(/[^a-z0-9-]/gi, '').toLowerCase(),
      name: cleanName(input && input.name),
      service: cleanService(input && input.service),
      group: input && input.group,
      tags: input && input.tags,
      pinned: input && input.pinned,
      favorite: input && input.favorite,
      note: input && input.note,
      createdAt: Date.now(),
      lastOpenedAt: 0,
    });
    profiles.push(profile);
    saveProfiles(profiles);
    flagChecklist('profile');
    refreshMenus();
    return profiles;
  });

  ipcMain.handle('mas:edit-profile', async (event, input) => {
    assertShellSender(event);
    const profiles = loadProfiles();
    const profile = findProfile(profiles, input && input.id);
    const nextService = cleanService(input && input.service);
    profile.name = cleanName(input && input.name);
    if (input && 'group' in input) profile.group = cleanGroup(input.group);
    if (input && 'tags' in input) profile.tags = cleanTags(input.tags);
    if (input && 'pinned' in input) profile.pinned = Boolean(input.pinned);
    if (input && 'favorite' in input) profile.favorite = Boolean(input.favorite);
    if (input && 'note' in input) profile.note = cleanNote(input.note);
    if (nextService !== profile.service) {
      // A partition must never carry one service's session into another.
      await clearProfileData(profile.id);
      profile.service = nextService;
      profile.lastClearedAt = Date.now();
      if (activeProfileId === profile.id) activeProfileId = null;
    }
    saveProfiles(profiles);
    refreshMenus();
    return profiles;
  });

  ipcMain.handle('mas:delete-profile', async (event, id) => {
    assertShellSender(event);
    const profiles = loadProfiles();
    findProfile(profiles, id);
    await clearProfileData(id);
    if (activeProfileId === id) activeProfileId = null;
    const next = profiles.filter((p) => p.id !== id);
    saveProfiles(next);
    const settings = loadSettings();
    settings.recentIds = settings.recentIds.filter((x) => x !== id);
    saveSettings(settings);
    const stats = loadStats();
    delete stats.opensByProfile[id];
    saveStats(stats);
    // Macros that opened this profile would dangle — remove them.
    saveMacros(loadMacros().filter(
      (m) => !(m.action === 'open-profile' && m.targetId === id)));
    layoutProfileViews();
    refreshMenus();
    return next;
  });

  ipcMain.handle('mas:clear-profile', async (event, id) => {
    assertShellSender(event);
    const profiles = loadProfiles();
    const profile = findProfile(profiles, id);
    await clearProfileData(id);
    profile.lastClearedAt = Date.now();
    saveProfiles(profiles);
    if (activeProfileId === id) activeProfileId = null;
    layoutProfileViews();
    refreshMenus();
    return profiles;
  });

  ipcMain.handle('mas:open-profile', (event, id) => {
    assertShellSender(event);
    const profiles = loadProfiles();
    const profile = findProfile(profiles, id);
    profile.lastOpenedAt = Date.now();
    saveProfiles(profiles);
    const settings = loadSettings();
    settings.recentIds = [profile.id, ...settings.recentIds.filter((x) => x !== profile.id)].slice(0, 20);
    saveSettings(settings);
    saveStats(recordOpen(loadStats(), profile, Date.now(),
      Boolean(activeProfileId && activeProfileId !== profile.id)));
    showProfile(profile);
    return { id: profile.id, name: profile.name, service: profile.service };
  });

  ipcMain.handle('mas:show-home', (event) => {
    assertShellSender(event);
    activeProfileId = null;
    hideProfileView();
    if (mainWindow) mainWindow.setTitle('Multi AI Switcher');
    refreshMenus();
    return true;
  });

  // Drawer/dialog/vault overlays must hide the native profile view, which
  // otherwise renders above the shell UI.
  ipcMain.handle('mas:set-overlay', (event, open) => {
    assertShellSender(event);
    overlayOpen = Boolean(open) || !activeProfileId;
    layoutProfileViews();
    return true;
  });

  ipcMain.handle('mas:vault-load', (event) => {
    assertShellSender(event);
    return loadVault();
  });

  ipcMain.handle('mas:vault-save', (event, items) => {
    assertShellSender(event);
    if (!Array.isArray(items)) throw new Error('Vault must be a list');
    const before = loadVault().length;
    const clean = cleanVaultItems(items);
    writeJson('vault.json', clean);
    if (clean.length > before) {
      flagChecklist('vault');
      const stats = loadStats();
      stats.vaultSaves += clean.length - before;
      stats.lastUsedAt = Date.now();
      saveStats(stats);
    }
    return clean;
  });

  ipcMain.handle('mas:vault-export-markdown', (event) => {
    assertShellSender(event);
    return vaultToMarkdown(loadVault());
  });

  ipcMain.handle('mas:get-settings', (event) => {
    assertShellSender(event);
    return loadSettings();
  });

  ipcMain.handle('mas:set-settings', (event, partial) => {
    assertShellSender(event);
    const saved = saveSettings(cleanSettings(partial, loadSettings()));
    // Only an explicit toggle touches the OS login item.
    if (partial && 'autoLaunch' in partial) applyAutoLaunch(saved.autoLaunch);
    return saved;
  });

  // Backup: metadata + vault + settings only (see buildBackup). The
  // renderer downloads the returned object as a JSON file; import takes
  // parsed JSON back and re-validates everything here in main.
  ipcMain.handle('mas:export-backup', (event) => {
    assertShellSender(event);
    const backup = buildBackup(
      loadProfiles(), loadVault(), loadSettings(), loadPrompts(), loadMacros());
    flagChecklist('backup');
    return backup;
  });

  ipcMain.handle('mas:import-backup', async (event, input) => {
    assertShellSender(event);
    const incoming = sanitizeBackup(input && input.data);
    const replace = Boolean(input && input.replace);
    let profiles = loadProfiles();
    let vault = loadVault();
    let prompts = loadPrompts();
    let macros = loadMacros();
    if (replace) {
      for (const p of profiles) await clearProfileData(p.id);
      activeProfileId = null;
      profiles = [];
      vault = [];
      prompts = [];
      macros = [];
    }
    // Merge prompts, dropping exact title+body duplicates.
    const promptKeys = new Set(prompts.map((x) => `${x.title}|${x.body}`));
    prompts = prompts.concat(
      incoming.prompts.filter((x) => !promptKeys.has(`${x.title}|${x.body}`)));
    profiles = profiles.concat(incoming.profiles);
    // Merge vault, newest first, exact duplicates dropped.
    const seen = new Set(vault.map((v) => `${v.at}|${v.brief}`));
    vault = vault.concat(incoming.vault.filter((v) => !seen.has(`${v.at}|${v.brief}`)));
    vault.sort((a, b) => b.at - a.at);
    // Merge macros; an existing combo on this device wins over the import.
    const macroCombos = new Set(macros.map((m) => m.combo));
    macros = macros.concat(incoming.macros.filter((m) => !macroCombos.has(m.combo)));
    saveProfiles(profiles);
    writeJson('vault.json', cleanVaultItems(vault));
    savePrompts(prompts);
    saveMacros(macros);
    // Keep this device's onboarding/recent/auto-launch state (a backup must
    // never silently enable start-at-login); adopt look & access prefs.
    const current = loadSettings();
    const settings = saveSettings({
      ...incoming.settings,
      onboarded: current.onboarded,
      autoLaunch: current.autoLaunch,
      recentIds: current.recentIds.filter((id) => profiles.some((p) => p.id === id)),
      // Device-local Wave6 state never travels in a backup (either way).
      ...Object.fromEntries(DEVICE_LOCAL_SETTINGS.map((k) => [k, current[k]])),
    });
    layoutProfileViews();
    refreshMenus();
    return {
      profiles: loadProfiles(), vault: loadVault(), prompts: loadPrompts(),
      macros: loadMacros(), settings, imported: incoming.profiles.length,
    };
  });

  // Prompt library + snippets ---------------------------------------------
  ipcMain.handle('mas:prompts-load', (event) => {
    assertShellSender(event);
    return loadPrompts();
  });

  ipcMain.handle('mas:prompt-save', (event, input) => {
    assertShellSender(event);
    const prompts = loadPrompts();
    const existing = input && input.id ? prompts.find((x) => x.id === input.id) : null;
    const item = cleanPromptItem({
      ...(existing || {}),
      ...(input || {}),
      id: existing ? existing.id : undefined,
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now(),
      useCount: existing ? existing.useCount : 0,
      lastUsedAt: existing ? existing.lastUsedAt : 0,
      // Editing keeps the favorite unless the form explicitly toggles it.
      favorite: input && 'favorite' in input
        ? input.favorite === true : Boolean(existing && existing.favorite),
    });
    if (!item) throw new Error('Prompt text is required');
    flagChecklist('prompt');
    const next = existing
      ? prompts.map((x) => (x.id === item.id ? item : x))
      : [item, ...prompts];
    return savePrompts(next);
  });

  ipcMain.handle('mas:prompt-delete', (event, id) => {
    assertShellSender(event);
    saveMacros(loadMacros().filter(
      (m) => !(m.action === 'copy-prompt' && m.targetId === id)));
    return savePrompts(loadPrompts().filter((x) => x.id !== id));
  });

  // Keyboard macros ---------------------------------------------------------
  ipcMain.handle('mas:macros-load', (event) => {
    assertShellSender(event);
    return loadMacros();
  });

  ipcMain.handle('mas:macro-save', (event, input) => {
    assertShellSender(event);
    const macros = loadMacros();
    const existing = input && input.id ? macros.find((x) => x.id === input.id) : null;
    const item = cleanMacro({
      ...(existing || {}),
      ...(input || {}),
      id: existing ? existing.id : undefined,
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now(),
      useCount: existing ? existing.useCount : 0,
      lastUsedAt: existing ? existing.lastUsedAt : 0,
    });
    if (!item) {
      throw new Error('Macro needs a valid combo (Ctrl/Cmd/Alt + key, not a ' +
        'built-in or editing shortcut), an action, and a target where required');
    }
    if (item.action === 'open-profile' &&
        !loadProfiles().some((p) => p.id === item.targetId)) {
      throw new Error('Macro target profile not found');
    }
    if (item.action === 'copy-prompt' &&
        !loadPrompts().some((p) => p.id === item.targetId)) {
      throw new Error('Macro target prompt not found');
    }
    const clash = macros.find((m) => m.combo === item.combo && m.id !== item.id);
    if (clash) throw new Error(`Combo ${item.combo} is already used by "${clash.name}"`);
    return saveMacros(existing
      ? macros.map((x) => (x.id === item.id ? item : x))
      : [...macros, item]);
  });

  ipcMain.handle('mas:macro-delete', (event, id) => {
    assertShellSender(event);
    return saveMacros(loadMacros().filter((x) => x.id !== id));
  });

  ipcMain.handle('mas:set-macro-recording', (event, recording) => {
    assertShellSender(event);
    // Bounded: even if the renderer never clears it, shortcuts resume.
    macroRecordingUntil = recording ? Date.now() + 20000 : 0;
    return true;
  });

  ipcMain.handle('mas:macro-use', (event, id) => {
    assertShellSender(event);
    const macros = loadMacros();
    const item = macros.find((x) => x.id === id);
    if (!item) throw new Error('Macro not found');
    item.useCount += 1;
    item.lastUsedAt = Date.now();
    const stats = loadStats();
    stats.macroUses += 1;
    stats.lastUsedAt = Date.now();
    saveStats(stats);
    return saveMacros(macros);
  });

  // Records a use and copies the (variable-filled) text. The renderer sends
  // only the item id + filled text it built from that item; main re-checks
  // the id exists and caps the text. Nothing is typed into a profile page.
  ipcMain.handle('mas:prompt-use', (event, input) => {
    assertShellSender(event);
    const prompts = loadPrompts();
    const item = prompts.find((x) => x.id === (input && input.id));
    if (!item) throw new Error('Prompt not found');
    const text = String((input && input.text) || item.body).slice(0, 20000);
    item.useCount += 1;
    item.lastUsedAt = Date.now();
    savePrompts(prompts);
    flagChecklist('prompt');
    const stats = loadStats();
    stats.promptUses += 1;
    stats.lastUsedAt = Date.now();
    saveStats(stats);
    clipboard.writeText(text);
    return loadPrompts();
  });

  ipcMain.handle('mas:prompts-export-markdown', (event) => {
    assertShellSender(event);
    return promptsToMarkdown(loadPrompts());
  });

  ipcMain.handle('mas:prompts-export-pack', (event) => {
    assertShellSender(event);
    return buildPromptPack(loadPrompts());
  });

  // Merge-import only: existing prompts are kept, duplicates skipped,
  // secret-shaped items refused in main (see parsePromptPack).
  ipcMain.handle('mas:prompts-import-pack', (event, data) => {
    assertShellSender(event);
    const parsed = parsePromptPack(data);
    const merged = mergePromptPack(loadPrompts(), parsed.items);
    const prompts = savePrompts(merged.prompts);
    return {
      prompts, added: merged.added,
      duplicates: merged.duplicates, skipped: parsed.skipped,
    };
  });

  // Global search / health / stats -----------------------------------------
  ipcMain.handle('mas:global-search', (event, query) => {
    assertShellSender(event);
    const result = globalSearch(
      { profiles: loadProfiles(), vault: loadVault(), prompts: loadPrompts() }, query);
    if (result.query) {
      const stats = loadStats();
      stats.searches += 1;
      saveStats(stats);
    }
    return { ...result, recentSearches: loadSettings().recentSearches };
  });

  // Remember a search only when the user acts on it (opens a result /
  // presses Enter) — typing alone never fills the history, and a
  // secret-shaped query is refused in main whatever the renderer sends.
  ipcMain.handle('mas:remember-search', (event, query) => {
    assertShellSender(event);
    const settings = loadSettings();
    settings.recentSearches = recentSearchesAdd(settings.recentSearches, query);
    const saved = saveSettings(withChecklistFlag(settings, 'search'));
    return saved.recentSearches;
  });

  ipcMain.handle('mas:clear-recent-searches', (event) => {
    assertShellSender(event);
    const settings = loadSettings();
    settings.recentSearches = [];
    saveSettings(settings);
    return [];
  });

  ipcMain.handle('mas:get-checklist', (event) => {
    assertShellSender(event);
    const settings = loadSettings();
    const flags = deriveChecklistFlags({
      flags: settings.checklistFlags,
      profiles: loadProfiles(), vault: loadVault(),
      prompts: loadPrompts(), stats: loadStats(),
    });
    return {
      flags, progress: onboardingProgress(flags),
      dismissed: settings.checklistDismissed, steps: CHECKLIST_STEPS,
    };
  });

  ipcMain.handle('mas:stats-csv', (event) => {
    assertShellSender(event);
    return statsCsv(perDayStats(loadStats()));
  });

  ipcMain.handle('mas:profile-health', (event) => {
    assertShellSender(event);
    const reminder = loadSettings().sessionReminderDays;
    return loadProfiles().map((p) => profileHealth(p, Date.now(), reminder));
  });

  ipcMain.handle('mas:get-stats', (event) => {
    assertShellSender(event);
    return statsSummary(
      { profiles: loadProfiles(), vault: loadVault(), prompts: loadPrompts(), stats: loadStats() },
      Date.now());
  });

  ipcMain.handle('mas:reset-stats', (event) => {
    assertShellSender(event);
    saveStats(cleanStats({}));
    return statsSummary(
      { profiles: loadProfiles(), vault: loadVault(), prompts: loadPrompts(), stats: loadStats() },
      Date.now());
  });

  // App info + update check (check/notify only, no silent install) ---------
  ipcMain.handle('mas:get-app-info', (event) => {
    assertShellSender(event);
    return {
      version: app ? app.getVersion() : '0.0.0',
      platform: process.platform,
      releasesUrl: UPDATE_RELEASES_URL,
      lastUpdateResult,
      autoLaunch: autoLaunchStatus(loadSettings()),
    };
  });

  ipcMain.handle('mas:check-updates', async (event) => {
    assertShellSender(event);
    return checkForUpdates({ notify: false });
  });

  // Opens the release page main validated earlier (or the fixed releases
  // page). The renderer can never supply the URL.
  ipcMain.handle('mas:open-update-page', (event) => {
    assertShellSender(event);
    shell.openExternal(sanitizeReleaseUrl(lastUpdateResult && lastUpdateResult.url));
    return true;
  });

  ipcMain.handle('mas:copy-text', (event, text) => {
    assertShellSender(event);
    clipboard.writeText(String(text || ''));
    return true;
  });
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

if (app) {
  // One instance only: a second launch focuses the running app (its tray /
  // menu stay the single source of truth for profile switching).
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => showMainWindow());

    app.whenReady().then(() => {
      registerIpc();
      createWindow();
      createTray();
      refreshMenus();
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
        else showMainWindow();
      });
      // Read-only update check on launch (setting can turn it off). It only
      // notifies; downloading/installing is always the user's own action.
      try {
        if (loadSettings().checkUpdatesOnLaunch) {
          setTimeout(() => { checkForUpdates({ notify: true }).catch(() => {}); }, 4000);
        }
      } catch { /* settings unreadable: skip the check, app still runs */ }
    });

    app.on('before-quit', () => { isQuitting = true; });

    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') app.quit();
    });
  }
}

// Pure helpers, exported for the Node test suite (test/main.test.js).
// Harmless inside Electron: nothing outside this file requires main.js.
module.exports = {
  SERVICES,
  ACCENTS,
  MAX_LIVE_VIEWS,
  UPDATE_REPO,
  UPDATE_RELEASES_URL,
  FONT_SCALES,
  SESSION_REMINDER_DAYS,
  LANGUAGES,
  MACRO_ACTIONS,
  isAllowedUrl,
  isValidStoredProfile,
  cleanGroup,
  cleanTags,
  cleanNote,
  normalizeProfile,
  cleanVaultItems,
  VAULT_MAX_VERSIONS,
  vaultToMarkdown,
  cleanPromptItem,
  cleanPrompts,
  promptsToMarkdown,
  buildPromptPack,
  parsePromptPack,
  mergePromptPack,
  profileHealth,
  looksSecret,
  searchNormalize,
  searchTokens,
  searchScore,
  searchMatches,
  searchSnippet,
  recentSearchesAdd,
  vaultSortItems,
  librarySortItems,
  sanitizeVarMemory,
  wordCount,
  CHECKLIST_STEPS,
  VAULT_SORTS,
  LIBRARY_SORTS,
  DEVICE_LOCAL_SETTINGS,
  cleanChecklistFlags,
  onboardingProgress,
  deriveChecklistFlags,
  withChecklistFlag,
  globalSearch,
  perDayStats,
  statsInsights,
  statsCsv,
  cleanStats,
  recordOpen,
  statsSummary,
  dayKey,
  usageStreaks,
  cleanCombo,
  isReservedCombo,
  cleanMacro,
  cleanMacros,
  macroForInput,
  autoLaunchSupport,
  pickEvictionVictim,
  parseVersion,
  compareVersions,
  sanitizeReleaseUrl,
  evaluateRelease,
  cleanCustomAccent,
  cleanSettings,
  buildBackup,
  sanitizeBackup,
  writeJsonAtomic,
  readJsonFile,
  shortcutForInput,
  buildAppMenuTemplate,
  buildTrayMenuTemplate,
  buildProfileMenuItems,
};

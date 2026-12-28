'use strict';

/* Shell UI for Multi AI Switcher (desktop).
   Talks to the main process only through the preload bridge.
   No passwords, no URLs: opening a profile sends just its id. */

const api = window.multiAiSwitcher;

const SERVICES = {
  Muse: { color: '#2f6b57', letter: 'M' },
  ChatGPT: { color: '#3a3a3a', letter: 'G' },
  Claude: { color: '#8a4b1f', letter: 'C' },
  Gemini: { color: '#4a5548', letter: '✦' },
};
const ACCENTS = [
  ['mint', 'Mint'], ['amber', 'Amber'], ['sky', 'Sky'],
  ['rose', 'Rose'], ['violet', 'Violet'], ['mono', 'Mono'], ['custom', 'Custom'],
];
const TOUR = [
  {
    title: 'Welcome to Multi AI Switcher',
    body: 'Add a profile for each of your own Muse, ChatGPT, Claude or Gemini accounts. ' +
      'This app has no password box at all — you always log in on the official website, ' +
      'inside that profile\'s own isolated session, like a separate browser profile.',
  },
  {
    title: 'Switch fast',
    body: 'Use the ☰ menu (Ctrl+B), Ctrl+1–9, or Ctrl+Tab to cycle through your recent ' +
      'profiles (Ctrl+Shift+Tab goes back, Ctrl+` returns to the previous one). ' +
      'Organise profiles with groups, tags and pins, and filter with the chips or Ctrl+K search.',
  },
  {
    title: 'Move context, back up safely',
    body: 'The Context Vault turns a pasted conversation into a transfer brief for another ' +
      'account. Backup export saves profile names/groups/tags, settings and vault briefs only — ' +
      'never passwords, cookies or sessions. Accent, motion and text size are under Appearance.',
  },
];

let profiles = [];
let activeId = null;
let mode = 'home'; // 'home' | 'profile' | 'vault' | 'prompts'
let drawerOpen = false;
let editingId = null;
let vaultItems = [];
let editingVaultId = null; // brief being edited: Save appends a version
let settings = {
  accent: 'mint', customAccent: '#7fc7a5', fontScale: 100, compact: false,
  onboarded: false, reduceMotion: false, largeText: false, recentIds: [],
  sessionReminderDays: 90, minimizeToTray: false, checkUpdatesOnLaunch: true,
  dismissedUpdateVersion: '', lastUpdateCheckAt: 0,
  language: 'en', autoLaunch: false,
  recentSearches: [], promptVarMemory: {}, checklistFlags: {},
  checklistDismissed: false, vaultSort: 'newest', librarySort: 'used',
  libraryFavOnly: false,
};

/* Main UI labels in English (default) and Bangla (opt-in toggle).
   Long explanatory paragraphs stay English; every primary label, button
   and heading switches. Elements opt in with data-i18n / -aria /
   -placeholder attributes; dynamically rendered labels call t(). */
const I18N = {
  en: {
    skipToProfiles: 'Skip to profiles', openMenu: 'Open account switcher menu',
    mainNav: 'Main', profiles: 'Profiles', contextVault: 'Context Vault',
    accountSwitcher: 'Account switcher', switchAccount: 'Switch account',
    switchHint: 'Tap a profile to switch. Login stays on the official site.',
    searchPlaceholder: 'Search name, group, tag or note  (Ctrl+K)',
    searchProfiles: 'Search profiles by name, group, tag or note',
    filterByGroup: 'Filter by group', favorites: 'Favorites',
    favoriteProfiles: 'Favorite profiles', recent: 'Recent',
    recentProfiles: 'Recent profiles', allProfiles: 'All profiles',
    noSearchMatch: 'No profiles match your search.',
    addProfilePlus: '+  Add profile', addProfile: 'Add profile',
    replayTour: 'Replay welcome tour',
    noPasswordsEver: 'No passwords in this app. Ever.',
    homeSub: 'Switch between your own Muse, ChatGPT, Claude and Gemini accounts — without ever typing a password into this app.',
    shieldLine: 'No account-password fields  ·  No password storage  ·  Official login pages only',
    filterProfilesByGroup: 'Filter profiles by group',
    homeEmpty: 'No profiles yet. Add your first profile — you will log in on the official site when you open it. No password is asked here.',
    homeFilterEmpty: 'No profiles in this group / search yet.',
    appearance: 'Appearance & accessibility',
    appearanceNote: 'Matte black stays; pick an accent. Settings live on this device only.',
    accentColour: 'Accent colour', reduceMotion: 'Reduce motion',
    largerText: 'Larger text', backupTitle: 'Backup — metadata + vault only',
    exportBackup: 'Export backup JSON', importBackup: 'Import backup…',
    chooseBackup: 'Choose a backup JSON file', howSafe: 'How it stays safe',
    honestLimits: 'Honest limits',
    vaultTitle: 'Context Vault — move context between accounts',
    fromProfile: 'From profile / service',
    pasteConversation: 'Paste conversation text or summary',
    makeBrief: 'Make transfer brief', saveToVault: 'Save to vault',
    transferBrief: 'Transfer brief (edit before copying)',
    copyBrief: 'Copy brief', exportVaultJson: 'Export vault JSON',
    importJson: 'Import JSON', chooseVaultFile: 'Choose a vault JSON file',
    savedBriefs: 'Saved briefs (this device only)',
    loadingOfficial: 'Loading the official site… use the ☰ menu (Ctrl+B) or Ctrl+Tab to switch profiles.',
    service: 'Service', profileName: 'Profile name',
    groupOptional: 'Group (optional)',
    tagsOptional: 'Tags (optional, comma separated)',
    profileNote: 'Private note (optional)',
    profileNoteHint: 'Stored on this device and included in backup exports. Never write a password here.',
    favorite: 'Favorite', pinToTop: 'Pin to top', cancel: 'Cancel',
    back: 'Back', skipTour: 'Skip tour', next: 'Next', getStarted: 'Get started',
    editProfile: 'Edit profile', saveChanges: 'Save changes',
    openProfile: 'Open profile', pin: 'Pin', unpin: 'Unpin',
    makeFavorite: '★ Favorite', removeFavorite: '★ Favorited',
    edit: 'Edit', clearData: 'Clear data', delete: 'Delete',
    all: 'All', ungrouped: 'Ungrouped', search: 'Search', prompts: 'Prompts',
    promptLibrary: 'Prompt Library', globalSearch: 'Global Search',
    language: 'Language', autoLaunch: 'Start at login (auto-launch)',
    localStats: 'Local stats', profileHealth: 'Profile health & session age',
    keyboardMacros: 'Keyboard macros', updates: 'Updates',
    keyboardShortcuts: 'Keyboard shortcuts', close: 'Close',
    exportVaultMd: 'Export vault Markdown',
    history: 'History', versionHistory: 'Version history',
    saveAsNewBrief: 'Save as new brief',
    exportPromptPack: 'Export prompt pack JSON',
    importPromptPack: 'Import prompt pack…',
    choosePromptPackFile: 'Choose a prompt pack JSON file',
    promptLibraryTitle: 'Prompt Library & Snippets',
    savedPrompts: 'Saved prompts & snippets (this device only)',
    resetStats: 'Reset stats', checkUpdates: 'Check for updates',
    openReleasePage: 'Open release page',
    statStreak: 'day streak (current)', statLongestStreak: 'longest streak (days)',
    statActiveDays: 'active days', statOpensToday: 'opens today',
    statOpensTotal: 'profile opens (total)', statOpens7: 'opens, last 7 days',
    statOpens30: 'opens, last 30 days', statProfiles: 'profiles',
    statVault: 'vault briefs', statPrompts: 'prompts + snippets',
    statPromptCopies: 'prompt copies', statSearches: 'global searches',
    statMacroUses: 'macro uses', statFavorites: 'favorites',
    gettingStarted: 'Getting started', hideChecklist: 'Hide checklist',
    recentSearches: 'Recent searches', clearHistory: 'Clear history',
    favoritesOnly: '★ Favorites only', exportStatsCsv: 'Export stats CSV',
    statPrev7: 'opens, previous 7 days', statBestDay: 'best day (opens)',
    statAvgDay: 'opens per active day', statSwitchRate: 'switch rate %',
    sortVault: 'Sort saved briefs', sortLibrary: 'Sort prompt library',
  },
  bn: {
    skipToProfiles: 'প্রোফাইলে যান', openMenu: 'অ্যাকাউন্ট বদলানোর মেনু খুলুন',
    mainNav: 'প্রধান', profiles: 'প্রোফাইল', contextVault: 'কনটেক্সট ভল্ট',
    accountSwitcher: 'অ্যাকাউন্ট সুইচার', switchAccount: 'অ্যাকাউন্ট বদলান',
    switchHint: 'বদলাতে প্রোফাইলে ট্যাপ করুন। লগইন অফিসিয়াল সাইটেই থাকবে।',
    searchPlaceholder: 'নাম, গ্রুপ, ট্যাগ বা নোট খুঁজুন  (Ctrl+K)',
    searchProfiles: 'নাম, গ্রুপ, ট্যাগ বা নোট দিয়ে প্রোফাইল খুঁজুন',
    filterByGroup: 'গ্রুপ অনুযায়ী ফিল্টার', favorites: 'প্রিয়',
    favoriteProfiles: 'প্রিয় প্রোফাইল', recent: 'সাম্প্রতিক',
    recentProfiles: 'সাম্প্রতিক প্রোফাইল', allProfiles: 'সব প্রোফাইল',
    noSearchMatch: 'আপনার খোঁজের সাথে কোনো প্রোফাইল মেলেনি।',
    addProfilePlus: '+  প্রোফাইল যোগ করুন', addProfile: 'প্রোফাইল যোগ করুন',
    replayTour: 'স্বাগত ট্যুর আবার দেখুন',
    noPasswordsEver: 'এই অ্যাপে কোনো পাসওয়ার্ড নয়। কখনোই নয়।',
    homeSub: 'পাসওয়ার্ড না দিয়েই নিজের Muse, ChatGPT, Claude ও Gemini অ্যাকাউন্ট বদলান।',
    shieldLine: 'অ্যাকাউন্ট পাসওয়ার্ডের ঘর নেই  ·  পাসওয়ার্ড সংরক্ষণ নেই  ·  শুধু অফিসিয়াল লগইন পেজ',
    filterProfilesByGroup: 'গ্রুপ অনুযায়ী প্রোফাইল ফিল্টার',
    homeEmpty: 'এখনো প্রোফাইল নেই। প্রথম প্রোফাইল যোগ করুন — খুললেই অফিসিয়াল সাইটে লগইন করবেন। এখানে পাসওয়ার্ড চাওয়া হয় না।',
    homeFilterEmpty: 'এই গ্রুপ/খোঁজে এখনো প্রোফাইল নেই।',
    appearance: 'চেহারা ও অ্যাক্সেসিবিলিটি',
    appearanceNote: 'ম্যাট ব্ল্যাক থাকবে; অ্যাকসেন্ট বেছে নিন। সেটিংস শুধু এই ডিভাইসে থাকে।',
    accentColour: 'অ্যাকসেন্ট রঙ', reduceMotion: 'মোশন কমান',
    largerText: 'বড় লেখা', backupTitle: 'ব্যাকআপ — শুধু মেটাডেটা + ভল্ট',
    exportBackup: 'ব্যাকআপ JSON রপ্তানি করুন', importBackup: 'ব্যাকআপ আমদানি করুন…',
    chooseBackup: 'ব্যাকআপ JSON ফাইল বেছে নিন', howSafe: 'কীভাবে নিরাপদ থাকে',
    honestLimits: 'সৎ সীমাবদ্ধতা',
    vaultTitle: 'কনটেক্সট ভল্ট — অ্যাকাউন্টের মধ্যে কনটেক্সট নিন',
    fromProfile: 'কোন প্রোফাইল / সার্ভিস থেকে',
    pasteConversation: 'কথোপকথনের লেখা বা সারাংশ পেস্ট করুন',
    makeBrief: 'ট্রান্সফার ব্রিফ বানান', saveToVault: 'ভল্টে সংরক্ষণ করুন',
    transferBrief: 'ট্রান্সফার ব্রিফ (কপির আগে সম্পাদনা করুন)',
    copyBrief: 'ব্রিফ কপি করুন', exportVaultJson: 'ভল্ট JSON রপ্তানি করুন',
    importJson: 'JSON আমদানি করুন', chooseVaultFile: 'ভল্ট JSON ফাইল বেছে নিন',
    savedBriefs: 'সংরক্ষিত ব্রিফ (শুধু এই ডিভাইসে)',
    loadingOfficial: 'অফিসিয়াল সাইট লোড হচ্ছে… প্রোফাইল বদলাতে ☰ মেনু (Ctrl+B) বা Ctrl+Tab ব্যবহার করুন।',
    service: 'সার্ভিস', profileName: 'প্রোফাইলের নাম',
    groupOptional: 'গ্রুপ (ঐচ্ছিক)',
    tagsOptional: 'ট্যাগ (ঐচ্ছিক, কমা দিয়ে আলাদা)',
    profileNote: 'ব্যক্তিগত নোট (ঐচ্ছিক)',
    profileNoteHint: 'এই ডিভাইসে থাকে এবং ব্যাকআপে যায়। এখানে কখনো পাসওয়ার্ড লিখবেন না।',
    favorite: 'প্রিয়', pinToTop: 'উপরে পিন করুন', cancel: 'বাতিল',
    back: 'পেছনে', skipTour: 'ট্যুর বাদ দিন', next: 'পরের', getStarted: 'শুরু করুন',
    editProfile: 'প্রোফাইল সম্পাদনা', saveChanges: 'পরিবর্তন সংরক্ষণ করুন',
    openProfile: 'প্রোফাইল খুলুন', pin: 'পিন করুন', unpin: 'পিন খুলুন',
    makeFavorite: '★ প্রিয় করুন', removeFavorite: '★ প্রিয় আছে',
    edit: 'সম্পাদনা', clearData: 'ডেটা মুছুন', delete: 'মুছুন',
    all: 'সব', ungrouped: 'গ্রুপ ছাড়া', search: 'খুঁজুন', prompts: 'প্রম্পট',
    promptLibrary: 'প্রম্পট লাইব্রেরি', globalSearch: 'গ্লোবাল খোঁজ',
    language: 'ভাষা', autoLaunch: 'লগইনেই শুরু করুন (অটো-লঞ্চ)',
    localStats: 'লোকাল পরিসংখ্যান', profileHealth: 'প্রোফাইলের অবস্থা ও সেশন বয়স',
    keyboardMacros: 'কীবোর্ড ম্যাক্রো', updates: 'আপডেট',
    keyboardShortcuts: 'কীবোর্ড শর্টকাট', close: 'বন্ধ করুন',
    exportVaultMd: 'ভল্ট Markdown রপ্তানি করুন',
    history: 'ইতিহাস', versionHistory: 'সংস্করণের ইতিহাস',
    saveAsNewBrief: 'নতুন ব্রিফ হিসেবে সংরক্ষণ করুন',
    exportPromptPack: 'প্রম্পট প্যাক JSON রপ্তানি করুন',
    importPromptPack: 'প্রম্পট প্যাক আমদানি করুন…',
    choosePromptPackFile: 'প্রম্পট প্যাক JSON ফাইল বেছে নিন',
    promptLibraryTitle: 'প্রম্পট লাইব্রেরি ও স্নিপেট',
    savedPrompts: 'সংরক্ষিত প্রম্পট ও স্নিপেট (শুধু এই ডিভাইসে)',
    resetStats: 'পরিসংখ্যান রিসেট করুন', checkUpdates: 'আপডেট আছে কিনা দেখুন',
    openReleasePage: 'রিলিজ পেজ খুলুন',
    statStreak: 'দিনের ধারা (চলতি)', statLongestStreak: 'সবচেয়ে লম্বা ধারা (দিন)',
    statActiveDays: 'সক্রিয় দিন', statOpensToday: 'আজ খোলা',
    statOpensTotal: 'প্রোফাইল খোলা (মোট)', statOpens7: 'খোলা, শেষ ৭ দিন',
    statOpens30: 'খোলা, শেষ ৩০ দিন', statProfiles: 'প্রোফাইল',
    statVault: 'ভল্ট ব্রিফ', statPrompts: 'প্রম্পট + স্নিপেট',
    statPromptCopies: 'প্রম্পট কপি', statSearches: 'গ্লোবাল খোঁজ',
    statMacroUses: 'ম্যাক্রো ব্যবহার', statFavorites: 'প্রিয়',
    gettingStarted: 'শুরু করুন', hideChecklist: 'চেকলিস্ট লুকান',
    recentSearches: 'সাম্প্রতিক খোঁজ', clearHistory: 'ইতিহাস মুছুন',
    favoritesOnly: '★ শুধু প্রিয়', exportStatsCsv: 'পরিসংখ্যান CSV রপ্তানি',
    statPrev7: 'খোলা, আগের ৭ দিন', statBestDay: 'সেরা দিন (খোলা)',
    statAvgDay: 'সক্রিয় দিনে খোলা', statSwitchRate: 'বদলের হার %',
    sortVault: 'ব্রিফ সাজান', sortLibrary: 'প্রম্পট সাজান',
  },
};

function t(key) {
  const lang = settings.language === 'bn' ? 'bn' : 'en';
  return (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
}

let applyingLanguage = false;
function applyLanguage() {
  document.documentElement.lang = settings.language === 'bn' ? 'bn' : 'en';
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    node.textContent = t(node.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((node) => {
    node.setAttribute('aria-label', t(node.dataset.i18nAria));
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    node.placeholder = t(node.dataset.i18nPlaceholder);
  });
  if (applyingLanguage) return;
  applyingLanguage = true;
  try {
    render();
    if (typeof renderVault === 'function' && $('vList')) renderVault();
    if (typeof renderPrompts === 'function') renderPrompts();
    if (typeof renderMacros === 'function') renderMacros();
  } finally {
    applyingLanguage = false;
  }
}
let groupFilter = ''; // '' = all, '__none' = ungrouped, else group name
let tourIndex = 0;
let lastFocus = null;
/* Ctrl+Tab cycle session: snapshot order taken on first press, so repeated
   presses walk the whole recent list instead of toggling the top two.
   A pause >1.2s ends the session and the next press re-snapshots. */
let cycle = null;

const $ = (id) => document.getElementById(id);
const grid = $('grid');
const drawer = $('drawer');
const scrim = $('scrim');
const searchInput = $('search');
const dialog = $('profileDialog');
const tourDialog = $('tourDialog');

function announce(message) {
  $('announcer').textContent = '';
  requestAnimationFrame(() => { $('announcer').textContent = message; });
}

function groups() {
  return [...new Set(profiles.map((p) => p.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function matches(p) {
  if (groupFilter === '__fav' && !p.favorite) return false;
  if (groupFilter === '__none' && p.group) return false;
  if (groupFilter && groupFilter !== '__none' && groupFilter !== '__fav' &&
      p.group !== groupFilter) return false;
  const q = searchInput.value.trim();
  if (!q) return true;
  const hay = [p.name, p.service, p.group || '', p.note || '',
    p.favorite ? 'favorite' : '', p.pinned ? 'pinned' : '',
    ...(p.tags || [])].join(' ');
  return searchMatches(hay, q);
}

/** Display order: favorites first, then pinned, then stored (Ctrl+1–9). */
function displayProfiles() {
  return profiles.filter(matches).slice().sort((a, b) =>
    Number(b.favorite) - Number(a.favorite) || Number(b.pinned) - Number(a.pinned));
}

/** Recent profiles, most recent first; falls back to lastOpenedAt. */
function recentProfiles(limit) {
  const byId = new Map(profiles.map((p) => [p.id, p]));
  const ordered = [];
  for (const id of settings.recentIds || []) {
    if (byId.has(id) && !ordered.includes(byId.get(id))) ordered.push(byId.get(id));
  }
  for (const p of profiles.slice().sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0))) {
    if (p.lastOpenedAt && !ordered.includes(p)) ordered.push(p);
  }
  return limit ? ordered.slice(0, limit) : ordered;
}

/* The native profile view renders above this page, so main must hide it
   whenever the drawer, a dialog, home or the vault is on screen. */
async function syncOverlay() {
  // Any open <dialog> (including prompt-variable fill, which a macro can
  // trigger while a profile page is showing) must hide the native view.
  const anyDialogOpen = Boolean(document.querySelector('dialog[open]'));
  const overlay = drawerOpen || anyDialogOpen || mode !== 'profile';
  await api.setOverlay(overlay);
}

function applySettings() {
  document.documentElement.dataset.accent = settings.accent || 'mint';
  // Custom accent: main validates #rrggbb; pick readable text on top of it.
  const root = document.documentElement;
  if (settings.accent === 'custom' && /^#[0-9a-f]{6}$/i.test(settings.customAccent || '')) {
    root.style.setProperty('--accent', settings.customAccent);
    const n = parseInt(settings.customAccent.slice(1), 16);
    const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    root.style.setProperty('--on-accent', lum > 0.62 ? '#0b0b0b' : '#ffffff');
  } else {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--on-accent');
  }
  root.style.setProperty('--font-scale', String((settings.fontScale || 100) / 100));
  document.body.classList.toggle('compact', Boolean(settings.compact));
  document.body.classList.toggle('reduce-motion', Boolean(settings.reduceMotion));
  document.body.classList.toggle('large-text', Boolean(settings.largeText));
  $('motionBtn').setAttribute('aria-pressed', String(Boolean(settings.reduceMotion)));
  $('textBtn').setAttribute('aria-pressed', String(Boolean(settings.largeText)));
  applyLanguage();
  renderAccentChips();
  if (typeof syncExtraSettingsUi === 'function') syncExtraSettingsUi();
}

async function updateSettings(partial) {
  settings = await api.setSettings(partial);
  applySettings();
}

function render() {
  renderChips();
  renderGrid();
  renderDrawer();
  const active = profiles.find((p) => p.id === activeId);
  $('activeName').textContent = active ? `● ${active.name}` : '';
  $('homeView').hidden = mode !== 'home';
  $('vaultView').hidden = mode !== 'vault';
  const promptsView = $('promptsView');
  if (promptsView) promptsView.hidden = mode !== 'prompts';
  $('profilePlaceholder').hidden = mode !== 'profile';
  // Tell assistive tech which main view is current.
  const current = { home: 'homeBtn', vault: 'vaultBtn', prompts: 'promptsBtn' }[mode];
  ['homeBtn', 'vaultBtn', 'promptsBtn', 'globalSearchBtn'].forEach((id) => {
    const btn = $(id);
    if (!btn) return;
    if (id === current) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  if (typeof renderExtraHome === 'function') renderExtraHome();
}

function chipRow(box, items, current, onPick) {
  // Rebuilding chips must not drop keyboard focus to <body>.
  const focusedValue = box.contains(document.activeElement)
    ? document.activeElement.dataset.chipValue : null;
  box.innerHTML = '';
  items.forEach(([value, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (value === current ? ' selected' : '');
    b.textContent = label;
    b.dataset.chipValue = value;
    b.setAttribute('aria-pressed', String(value === current));
    b.addEventListener('click', () => onPick(value));
    box.appendChild(b);
    if (focusedValue !== null && focusedValue === value) b.focus();
  });
}

function renderChips() {
  const items = [['', t('all')]];
  if (profiles.some((p) => p.favorite)) items.push(['__fav', `★ ${t('favorites')}`]);
  items.push(...groups().map((g) => [g, g]));
  if (profiles.some((p) => !p.group) && groups().length) items.push(['__none', t('ungrouped')]);
  const pick = (value) => { groupFilter = value; render(); };
  chipRow($('homeChips'), items, groupFilter, pick);
  chipRow($('groupChips'), items, groupFilter, pick);
  const list = $('groupList');
  list.innerHTML = '';
  groups().forEach((g) => {
    const o = document.createElement('option');
    o.value = g;
    list.appendChild(o);
  });
}

function renderAccentChips() {
  chipRow($('accentChips'), ACCENTS, settings.accent, async (value) => {
    await updateSettings({ accent: value });
    announce(`Accent ${value}`);
  });
}

function tagRow(p) {
  if (!p.group && !(p.tags || []).length) return null;
  const row = document.createElement('div');
  row.className = 'tags';
  if (p.group) {
    const g = document.createElement('span');
    g.className = 'tag group-tag';
    g.textContent = p.group;
    row.appendChild(g);
  }
  (p.tags || []).forEach((t) => {
    const s = document.createElement('span');
    s.className = 'tag';
    s.textContent = `#${t}`;
    row.appendChild(s);
  });
  return row;
}

function renderGrid() {
  grid.innerHTML = '';
  const list = displayProfiles();
  $('homeEmpty').hidden = profiles.length !== 0;
  $('homeFilterEmpty').hidden = !(profiles.length && !list.length);
  list.forEach((p) => {
    const s = SERVICES[p.service] || SERVICES.Muse;
    const card = document.createElement('article');
    card.className = 'card' + (p.id === activeId ? ' active' : '');
    card.setAttribute('aria-label',
      `${p.name}, ${p.service} profile${p.favorite ? ', favorite' : ''}${p.id === activeId ? ', active' : ''}`);

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.background = s.color;
    avatar.textContent = s.letter;
    avatar.setAttribute('aria-hidden', 'true');

    const title = document.createElement('h3');
    title.textContent = (p.favorite ? '★ ' : '') + (p.pinned ? '📌 ' : '') + p.name;

    const svc = document.createElement('div');
    svc.className = 'svc';
    svc.textContent = `${p.service} · official site login`;
    if (p.id === activeId) {
      const badge = document.createElement('span');
      badge.className = 'active-badge';
      badge.textContent = ' · ● active';
      svc.appendChild(badge);
    }

    const row = document.createElement('div');
    row.className = 'row';
    const favBtn = makeButton(
      p.favorite ? t('removeFavorite') : t('makeFavorite'), 'fav-btn',
      () => toggleFavorite(p),
      `${p.favorite ? 'Remove favorite' : 'Make favorite'}: ${p.name}`);
    favBtn.setAttribute('aria-pressed', String(Boolean(p.favorite)));
    const pinBtn = makeButton(p.pinned ? t('unpin') : t('pin'), '',
      () => togglePin(p), `${p.pinned ? 'Unpin' : 'Pin'} ${p.name}`);
    pinBtn.setAttribute('aria-pressed', String(Boolean(p.pinned)));
    row.append(
      makeButton(t('openProfile'), 'primary', () => openProfile(p.id), `Open ${p.name}`),
      favBtn,
      pinBtn,
      makeButton(t('edit'), '', () => openDialog(p), `Edit ${p.name}`),
      makeButton(t('clearData'), '', () => clearProfile(p), `Clear data for ${p.name}`),
      makeButton(t('delete'), 'danger', () => deleteProfile(p), `Delete ${p.name}`)
    );

    card.append(avatar, title, svc);
    if (p.note) {
      const noteEl = document.createElement('p');
      noteEl.className = 'profile-note';
      noteEl.textContent = p.note;
      card.appendChild(noteEl);
    }
    const health = typeof healthById !== 'undefined' ? healthById.get(p.id) : null;
    if (health && health.needsAttention) {
      const note = document.createElement('div');
      note.className = 'health-note health-' + health.level;
      note.textContent = '⚠ ' + health.message;
      card.appendChild(note);
    } else if (health && health.sessionAgeDays !== null) {
      const note = document.createElement('div');
      note.className = 'health-note';
      note.textContent = `Session partition: ${health.sessionAgeDays} day(s) old` +
        (health.daysSinceOpened !== null ? ` · opened ${health.daysSinceOpened} day(s) ago` : '');
      card.appendChild(note);
    }
    const tags = tagRow(p);
    if (tags) card.appendChild(tags);
    card.appendChild(row);
    grid.appendChild(card);
  });

  const add = document.createElement('button');
  add.className = 'add';
  add.type = 'button';
  add.textContent = t('addProfilePlus');
  add.addEventListener('click', () => openDialog(null));
  grid.appendChild(add);
}

function drawerButton(p) {
  const s = SERVICES[p.service] || SERVICES.Muse;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'drawer-profile' + (p.id === activeId ? ' active' : '');
  if (p.id === activeId) b.setAttribute('aria-current', 'true');
  b.setAttribute('aria-label',
    `Switch to ${p.name} (${p.service})${p.favorite ? ', favorite' : ''}`);

  const avatar = document.createElement('span');
  avatar.className = 'drawer-avatar';
  avatar.style.background = s.color;
  avatar.textContent = s.letter;
  avatar.setAttribute('aria-hidden', 'true');

  const meta = document.createElement('span');
  meta.className = 'meta';
  const name = document.createElement('b');
  name.textContent = (p.favorite ? '★ ' : '') + (p.pinned ? '📌 ' : '') + p.name;
  const small = document.createElement('small');
  const shortcutIndex = profiles.indexOf(p);
  const bits = [p.service, p.group, ...(p.tags || []).map((tag) => `#${tag}`)].filter(Boolean);
  small.textContent =
    bits.join(' · ') +
    (shortcutIndex >= 0 && shortcutIndex < 9 ? ` · Ctrl+${shortcutIndex + 1}` : '');
  meta.append(name, small);
  if (p.note) {
    const noteEl = document.createElement('small');
    noteEl.className = 'drawer-note';
    noteEl.textContent = p.note.replace(/\s+/g, ' ').slice(0, 80);
    meta.appendChild(noteEl);
  }

  b.append(avatar, meta);
  if (p.id === activeId) {
    const dot = document.createElement('span');
    dot.className = 'active-dot';
    dot.textContent = '● active';
    b.appendChild(dot);
  }
  b.addEventListener('click', () => openProfile(p.id));
  return b;
}

function renderDrawer() {
  const searching = Boolean(searchInput.value.trim()) || groupFilter === '__fav';
  const favorites = profiles.filter((p) => p.favorite);
  $('favoritesBox').hidden = favorites.length === 0 || searching;
  const favBox = $('favoriteProfiles');
  favBox.innerHTML = '';
  favorites.forEach((p) => favBox.appendChild(drawerButton(p)));

  const recent = recentProfiles(4).filter((p) => p.id !== activeId);
  $('recentBox').hidden = recent.length === 0 || searching;
  const recentBox = $('recentProfiles');
  recentBox.innerHTML = '';
  recent.forEach((p) => recentBox.appendChild(drawerButton(p)));

  const box = $('drawerProfiles');
  box.innerHTML = '';
  const list = displayProfiles();
  $('drawerEmpty').hidden = list.length !== 0;
  list.forEach((p) => box.appendChild(drawerButton(p)));
}

function makeButton(label, className, onClick, ariaLabel) {
  const b = document.createElement('button');
  b.type = 'button';
  if (className) b.className = className;
  b.textContent = label;
  if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
  b.addEventListener('click', onClick);
  return b;
}

// ---------------------------------------------------------------------------
// Drawer / views
// ---------------------------------------------------------------------------

async function setDrawer(open, focusSearch) {
  if (open) lastFocus = document.activeElement;
  drawerOpen = open;
  drawer.classList.toggle('open', open);
  scrim.classList.toggle('open', open);
  // A closed drawer is off-screen: keep it out of tab order and the
  // accessibility tree entirely (inert + aria-hidden), not just moved away.
  drawer.inert = !open;
  drawer.setAttribute('aria-hidden', String(!open));
  $('menuBtn').setAttribute('aria-expanded', String(open));
  await syncOverlay();
  if (open && focusSearch) {
    searchInput.focus();
    searchInput.select();
  } else if (!open && lastFocus && lastFocus.focus && mode !== 'profile') {
    lastFocus.focus();
  }
}

async function showHome() {
  mode = 'home';
  activeId = null;
  cycle = null;
  await api.showHome();
  await setDrawer(false);
  render();
}

async function showVault() {
  mode = 'vault';
  await setDrawer(false);
  render();
  await syncOverlay();
}

async function openProfile(id) {
  const opened = await api.openProfile(id);
  activeId = opened.id;
  mode = 'profile';
  drawerOpen = false;
  drawer.classList.remove('open');
  drawer.inert = true;
  drawer.setAttribute('aria-hidden', 'true');
  scrim.classList.remove('open');
  $('menuBtn').setAttribute('aria-expanded', 'false');
  // Keep local recent order in step with main's persisted copy.
  settings.recentIds = [id, ...(settings.recentIds || []).filter((x) => x !== id)].slice(0, 20);
  const p = profiles.find((x) => x.id === id);
  if (p) p.lastOpenedAt = Date.now();
  render();
  await syncOverlay();
  announce(`Switched to ${opened.name} (${opened.service})`);
  if (typeof refreshChecklist === 'function') refreshChecklist();
  if (typeof refreshStats === 'function') refreshStats();
  if (typeof refreshHealth === 'function') refreshHealth();
}

/** Ctrl+Tab: walk the recent list; Ctrl+Shift+Tab walks it backwards. */
async function cycleProfile(direction) {
  if (profiles.length < 2) {
    announce(profiles.length ? 'Only one profile — add another to cycle' : 'No profiles yet');
    return;
  }
  const now = Date.now();
  if (!cycle || now - cycle.at > 1200) {
    // Snapshot: recent first, then the rest in stored order.
    const recent = recentProfiles();
    const rest = profiles.filter((p) => !recent.includes(p));
    const order = [...recent, ...rest].map((p) => p.id);
    const activeIndex = order.indexOf(activeId);
    // From home/vault, first press should land on the most recent profile.
    const start = activeIndex >= 0 ? activeIndex : direction > 0 ? -1 : 0;
    cycle = { order, index: start, at: now };
  }
  cycle.index = (cycle.index + direction + cycle.order.length) % cycle.order.length;
  cycle.at = now;
  await openProfile(cycle.order[cycle.index]);
}

async function previousProfile() {
  const target = recentProfiles().find((p) => p.id !== activeId);
  if (target) {
    cycle = null;
    await openProfile(target.id);
  } else {
    announce('No previous profile yet');
  }
}

// ---------------------------------------------------------------------------
// Profile add / edit / clear / delete
// ---------------------------------------------------------------------------

async function togglePin(profile) {
  profiles = await api.editProfile(profile.id, profile.name, profile.service, {
    group: profile.group || '',
    tags: profile.tags || [],
    pinned: !profile.pinned,
    favorite: Boolean(profile.favorite),
    note: profile.note || '',
  });
  render();
  announce(`${profile.name} ${profile.pinned ? 'unpinned' : 'pinned'}`);
}

async function toggleFavorite(profile) {
  profiles = await api.editProfile(profile.id, profile.name, profile.service, {
    group: profile.group || '',
    tags: profile.tags || [],
    pinned: Boolean(profile.pinned),
    favorite: !profile.favorite,
    note: profile.note || '',
  });
  if (!profiles.some((p) => p.favorite) && groupFilter === '__fav') groupFilter = '';
  render();
  announce(profile.favorite
    ? `${profile.name} removed from favorites`
    : `${profile.name} added to favorites`);
  if (typeof refreshStats === 'function') refreshStats();
}

async function openDialog(profile) {
  editingId = profile ? profile.id : null;
  lastFocus = document.activeElement;
  $('dialogTitle').textContent = profile ? t('editProfile') : t('addProfile');
  $('saveBtn').textContent = profile ? t('saveChanges') : t('addProfile');
  $('dialogNote').textContent = profile
    ? 'Rename this profile, or change its service. Changing the service clears this profile\'s saved login first, so sessions never mix. No password is asked here.'
    : 'Give it a name like "Muse — Personal". You\'ll log in on the official site when you open it. No password is asked here.';
  $('svc').value = profile ? profile.service : 'Muse';
  $('pname').value = profile ? profile.name : '';
  $('pgroup').value = profile ? profile.group || '' : '';
  $('ptags').value = profile ? (profile.tags || []).join(', ') : '';
  $('pnote').value = profile ? profile.note || '' : '';
  $('pfavorite').checked = profile ? Boolean(profile.favorite) : false;
  $('ppinned').checked = profile ? Boolean(profile.pinned) : false;
  await setDrawer(false);
  dialog.showModal();
  await syncOverlay();
  $('pname').focus();
}

async function closeDialog() {
  dialog.close();
  editingId = null;
  await syncOverlay();
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

async function saveDialog() {
  const name = $('pname').value.trim();
  const service = $('svc').value;
  const meta = {
    group: $('pgroup').value.trim(),
    tags: $('ptags').value.split(',').map((tag) => tag.trim()).filter(Boolean),
    pinned: $('ppinned').checked,
    favorite: $('pfavorite').checked,
    note: $('pnote').value.trim(),
  };
  if (!name) {
    alert('Give the profile a name first.');
    $('pname').focus();
    return;
  }
  try {
    if (editingId) {
      const before = profiles.find((p) => p.id === editingId);
      if (before && before.service !== service) {
        const ok = confirm(
          `Change "${before.name}" from ${before.service} to ${service}?\n\n` +
            'Its saved login/session will be cleared first so accounts never mix.'
        );
        if (!ok) return;
      }
      profiles = await api.editProfile(editingId, name, service, meta);
      if (before && before.service !== service && activeId === editingId) {
        activeId = null;
        mode = 'home';
      }
    } else {
      profiles = await api.addProfile(name, service, meta);
    }
  } catch (err) {
    alert(`Could not save profile: ${err.message || err}`);
    return;
  }
  await closeDialog();
  render();
  renderMacros();
  announce(`Profile ${name} saved`);
  if (typeof refreshChecklist === 'function') refreshChecklist();
  if (typeof refreshHealth === 'function') refreshHealth();
  if (typeof refreshStats === 'function') refreshStats();
}

async function clearProfile(profile) {
  const ok = confirm(
    `Clear all data for "${profile.name}"?\n\n` +
      'This wipes its isolated cookies/session completely, like logging out and deleting browser data for this profile only.'
  );
  if (!ok) return;
  profiles = await api.clearProfile(profile.id);
  if (typeof refreshHealth === 'function') await refreshHealth();
  if (activeId === profile.id) {
    activeId = null;
    mode = 'home';
  }
  render();
  await syncOverlay();
  announce(`Data cleared for ${profile.name}`);
}

async function deleteProfile(profile) {
  const ok = confirm(
    `Delete profile "${profile.name}"?\n\nIts isolated cookies/session will be wiped too.`
  );
  if (!ok) return;
  profiles = await api.deleteProfile(profile.id);
  settings.recentIds = (settings.recentIds || []).filter((x) => x !== profile.id);
  if (activeId === profile.id) {
    activeId = null;
    mode = 'home';
  }
  render();
  await syncOverlay();
  announce(`Profile ${profile.name} deleted`);
  macroItems = await api.macrosLoad();
  renderMacros();
  if (typeof refreshHealth === 'function') refreshHealth();
  if (typeof refreshStats === 'function') refreshStats();
}

// ---------------------------------------------------------------------------
// Onboarding tour
// ---------------------------------------------------------------------------

function renderTour() {
  const step = TOUR[tourIndex];
  $('tourStep').textContent = `Step ${tourIndex + 1} of ${TOUR.length}`;
  $('tourTitle').textContent = step.title;
  $('tourBody').textContent = step.body;
  $('tourBack').disabled = tourIndex === 0;
  $('tourNext').textContent = tourIndex === TOUR.length - 1 ? t('getStarted') : t('next');
}

async function openTour() {
  tourIndex = 0;
  lastFocus = document.activeElement;
  await setDrawer(false);
  renderTour();
  if (!tourDialog.open) tourDialog.showModal();
  await syncOverlay();
  $('tourNext').focus();
}

async function closeTour() {
  if (tourDialog.open) tourDialog.close();
  if (!settings.onboarded) await updateSettings({ onboarded: true });
  await syncOverlay();
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

// ---------------------------------------------------------------------------
// Backup export / import (metadata + vault only — main re-validates)
// ---------------------------------------------------------------------------

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function wireBackup() {
  $('backupExport').addEventListener('click', async () => {
    const backup = await api.exportBackup();
    downloadJson(`multi-ai-switcher-backup-${new Date().toISOString().slice(0, 10)}.json`, backup);
    announce('Backup exported. It contains no passwords, cookies or sessions.');
    if (typeof refreshChecklist === 'function') refreshChecklist();
  });
  $('backupImportBtn').addEventListener('click', () => $('backupImport').click());
  $('backupImport').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      alert('That file is not valid JSON.');
      return;
    }
    if (!confirm('Import this backup? Imported profiles start signed out — log in on each official site.')) return;
    const replace = confirm(
      'Replace everything?\n\nOK = REPLACE all current profiles (their sessions are wiped).\n' +
        'Cancel = MERGE: keep current profiles and add the imported ones.'
    );
    try {
      const result = await api.importBackup(data, replace);
      profiles = result.profiles;
      vaultItems = result.vault;
      if (Array.isArray(result.prompts)) promptItems = result.prompts;
      if (Array.isArray(result.macros)) macroItems = result.macros;
      settings = result.settings;
      if (replace) {
        activeId = null;
        mode = 'home';
      }
      groupFilter = '';
      applySettings();
      render();
      renderVault();
      if (typeof refreshChecklist === 'function') refreshChecklist();
      if (typeof renderPrompts === 'function') renderPrompts();
      if (typeof refreshHealth === 'function') await refreshHealth();
      await syncOverlay();
      announce(`Imported ${result.imported} profile(s)`);
      alert(`Imported ${result.imported} profile(s). Open each one and log in on the official site.`);
    } catch (err) {
      alert(`Import failed: ${err.message || err}`);
    }
  });
}

// ---------------------------------------------------------------------------
// Context Vault — local-only, user-initiated copy/paste transfer
// ---------------------------------------------------------------------------

const VAULT_BRIEF_DEFAULTS = {
  maxChars: 6000,        // hard cap on the whole brief, FULL CONTEXT included
  maxItemChars: 240,     // per bullet / goal cap (ellipsis-truncated)
  includeFullContext: true,
  limits: { decisions: 8, files: 12, links: 12, nextSteps: 8, blockers: 6, questions: 6 },
};

/** Redact obvious secrets so a brief never carries them into another account. */
function redactVaultSecrets(text) {
  return String(text == null ? '' : text)
    .replace(/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)/g, '[REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})\b/g, '[REDACTED]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [REDACTED]')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s\/:@]+:)[^\s\/@]+(@)/gi, '$1[REDACTED]$2')
    .replace(/\b([\w-]*?(?:password|passwd|pwd|api[_ -]?key|access[_ -]?token|auth[_ -]?token|refresh[_ -]?token|id[_ -]?token|client[_ -]?secret|private[_ -]?key|secret|token|cookie|session[_ -]?(?:id|token|cookie))(?:[_-][\w-]+)*)\s*[:=]\s*\S+/gi, '$1: [REDACTED]');
}

const VAULT_LABEL_MAP = (() => {
  const map = {};
  const add = (section, labels) => labels.forEach((l) => { map[l] = section; });
  add('goal', ['goal', 'objective', 'topic', 'project', 'problem',
    'goal of this session', 'main point', 'main point in one line',
    'subject / chapter', 'piece', 'piece (essay / email / story / post)']);
  add('decisions', ['decision', 'decisions', 'decided', 'decisions already made',
    'decisions already made (do not redo)', 'constraint', 'constraints',
    'constraints (language, libraries, style)', 'what i already tried',
    'current state', 'current state (what works)', 'done', 'completed']);
  add('files', ['file', 'files', 'files changed', 'files changed so far',
    'code / files involved', 'files involved']);
  add('links', ['link', 'links', 'url', 'urls', 'reference', 'references']);
  add('nextSteps', ['next', 'next step', 'next steps', 'next task', 'todo',
    'to do', 'action', 'action item', 'action items', 'pending', 'plan']);
  add('blockers', ['blocker', 'blockers', 'blocked', 'blocked by', 'stuck on',
    'topics i am stuck on', 'issue', 'issues', 'error', 'error message / logs',
    'what actually happens']);
  add('questions', ['question', 'questions', 'open question', 'open questions',
    'questions from last session', 'unclear']);
  // Known template labels that feed FULL CONTEXT only — never keyword-classified.
  add('context', ['what i expected', 'steps to reproduce', 'exam or deadline',
    'topics i already understand', 'audience and tone', 'draft or outline so far',
    'points that must be included', 'length / format limits',
    'how i learn best', 'how i learn best (examples, practice questions, step by step)']);
  return map;
})();

const VAULT_HEADINGS = new Set([
  'bug fix handover', 'continue coding', 'study session', 'writing handover',
  'context transfer brief', 'full context',
]);

function vaultCleanLine(raw) {
  let s = raw.replace(/^\s*>\s?/, '');                         // blockquote
  for (let i = 0; i < 2; i++) {                                // "Assistant: 1. …" / "1. User: …"
    s = s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')              // bullet / numbering
         .replace(/^#{1,6}\s+/, '')                            // markdown heading
         .replace(/^(?:user|assistant|human|me|ai|chatgpt|claude|gemini|muse)\s*:\s*/i, '');
  }
  return s.replace(/\*\*([^*]+)\*\*/g, '$1').trim();           // bold markers
}

function vaultNorm(s) {
  // Unicode letters/marks/numbers, not just [a-z0-9]: pure-Bangla (and any
  // non-Latin) items must not all normalise to '' and collapse in dedupe.
  // \p{M} keeps Bangla vowel signs / virama / nukta with their letters;
  // NFC makes composed and decomposed spellings of a word dedupe together.
  return s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

function vaultTruncate(s, max) {
  return s.length <= max ? s : s.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

/** Push with dedupe: exact-normalized duplicates and contained near-dupes collapse. */
function vaultPush(list, item, maxItemChars) {
  const value = vaultTruncate(item.trim(), maxItemChars);
  if (!value) return;
  const norm = vaultNorm(value);
  const tokens = new Set(norm.split(' ').filter(Boolean));
  for (let i = 0; i < list.length; i++) {
    const existing = vaultNorm(list[i]);
    if (existing === norm) return;
    const existingTokens = new Set(existing.split(' ').filter(Boolean));
    const smaller = tokens.size <= existingTokens.size ? tokens : existingTokens;
    const larger = smaller === tokens ? existingTokens : tokens;
    const shared = [...smaller].filter((t) => larger.has(t)).length;
    const contained = Math.min(existing.length, norm.length) >= 20 &&
      (existing.includes(norm) || norm.includes(existing));
    const nearDupe = smaller.size >= 5 && shared / smaller.size >= 0.9;
    if (contained || nearDupe) {
      if (norm.length > existing.length) list[i] = value;     // keep the longer wording
      return;
    }
  }
  list.push(value);
}

function vaultExtractLinks(text) {
  const links = [];
  const seen = new Set();
  const add = (url) => {
    let u = url.replace(/[.,;:!?]+$/, '');
    while (u.endsWith(')') && (u.split(')').length - 1) > (u.split('(').length - 1)) u = u.slice(0, -1);
    if (/^www\./i.test(u)) u = 'https://' + u;
    if (u && !seen.has(u)) { seen.add(u); links.push(u); }
  };
  for (const m of text.matchAll(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)) add(m[1]); // markdown links
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/g)) add(m[0]);
  for (const m of text.matchAll(/\bwww\.[^\s<>"']+/g)) add(m[0]);
  return links;
}

function vaultExtractFiles(textWithoutLinks) {
  const files = [];
  const seen = new Set();
  const add = (p) => {
    const v = p.replace(/^[("'`]+|[)"'`,;:]+$/g, '').replace(/\.$/, '');
    if (v && !seen.has(v)) { seen.add(v); files.push(v); }
  };
  for (const m of textWithoutLinks.matchAll(/`([^`\n]+)`/g)) {
    if (/[./\\]/.test(m[1]) && !/\s/.test(m[1].trim())) add(m[1].trim());
  }
  const ext = 'js|ts|tsx|jsx|mjs|py|kt|kts|java|c|cpp|h|html|css|json|md|txt|pdf|png|jpe?g|webp|svg|gif|apk|zip|gradle|xml|ya?ml|toml|sh|bat|exe|dmg|appimage|mp4|mp3|wav';
  const re = new RegExp(
    '(?:[A-Za-z]:\\\\[^\\s"\']+|(?:\\.{1,2}\\/)?(?:[\\w.-]+\\/)+[\\w.-]+|[\\w][\\w.-]*\\.(?:' + ext + '))\\b', 'gi');
  for (const m of textWithoutLinks.matchAll(re)) {
    if (!/^\d+\.\d+$/.test(m[0])) add(m[0]);                    // not a version number
  }
  return files;
}

/**
 * extractBrief(text, opts) -> { goal, decisions[], files[], links[],
 *                               nextSteps[], blockers[], questions[] }
 * Pure and deterministic. One line lands in at most one prose section
 * (files/links are additionally harvested from every line).
 * Precedence: explicit "Label:" > checkbox > undecided→question >
 * resolved→decision > strong blocker > question > weak blocker >
 * decision > next step. Bare "final" / "then" never classify (old false
 * positives: "final exam", "then we ate").
 */
function extractBrief(text, opts) {
  const o = Object.assign({}, VAULT_BRIEF_DEFAULTS, opts || {});
  o.limits = Object.assign({}, VAULT_BRIEF_DEFAULTS.limits, (opts && opts.limits) || {});
  const clean = redactVaultSecrets(text);
  const out = { goal: '', decisions: [], files: [], links: [], nextSteps: [], blockers: [], questions: [] };

  out.links = vaultExtractLinks(clean).slice(0, o.limits.links);
  const noLinks = clean.replace(/https?:\/\/[^\s<>"']+/g, ' ').replace(/\bwww\.[^\s<>"']+/g, ' ');
  vaultExtractFiles(noLinks).forEach((f) => vaultPush(out.files, f, o.maxItemChars));
  out.files = out.files.slice(0, o.limits.files);

  const seenClassified = new Set();
  const goalCandidates = [];

  for (const rawLine of clean.split(/\n+/)) {
    const checkbox = rawLine.match(/^\s*[-*]\s*\[([ xX])\]\s*(.+)$/);
    const line = vaultCleanLine(checkbox ? checkbox[2] : rawLine);
    if (!line || VAULT_HEADINGS.has(vaultNorm(line))) continue;
    if (/^-{3,}$/.test(line)) continue;

    // Explicit "Label: value" (only labels we know; "12:30" etc. fall through).
    const labelMatch = line.match(/^([A-Za-z][A-Za-z /()_-]{1,48}?)\s*:\s*(.*)$/);
    const label = labelMatch ? labelMatch[1].trim().toLowerCase() : null;
    const section = label ? VAULT_LABEL_MAP[label] : undefined;
    if (section) {
      const value = labelMatch[2].trim();
      if (!value) continue;                                    // unfilled template field
      if (section === 'goal') { if (!out.goal) out.goal = vaultTruncate(value, o.maxItemChars); }
      else if (section === 'files' || section === 'links') {
        // Harvested above from the whole text; also keep bare names listed here.
        value.split(/[,;]/).map((v) => v.trim()).filter(Boolean)
          .forEach((v) => { if (!/^https?:/i.test(v)) vaultPush(out.files, v, o.maxItemChars); });
      } else if (section !== 'context') {
        vaultPush(out[section], value, o.maxItemChars);
      }
      continue;
    }
    if (label && !labelMatch[2].trim()) continue;              // any empty "Label:" line

    const norm = vaultNorm(line);
    if (seenClassified.has(norm)) continue;                    // cross-section dedupe

    let target = null;
    if (checkbox) target = checkbox[1].toLowerCase() === 'x' ? 'decisions' : 'nextSteps';
    else if (/\b(not|never|undecided|haven'?t|hasn'?t)\b[^.]{0,24}\b(decided|decision|approved|confirmed|chosen)\b/i.test(line) ||
             /\bundecided\b/i.test(line)) target = 'questions';
    else if (/^\s*(no|none|nothing)\b[^.]{0,16}\b(blockers?|blocked|issues?)\b/i.test(line)) target = null;
    else if (/\b(fixed|resolved|unblocked|no longer blocked|now works)\b/i.test(line)) target = 'decisions';
    else if (/\b(blocked|blocker|stuck|waiting (?:on|for))\b/i.test(line)) target = 'blockers';
    else if (/\?\s*$/.test(line) || /\bopen questions?\b/i.test(line)) target = 'questions';
    else if (/\b(cannot|can'?t|can not|fails?|failing|failure|error|crashes?|broken|doesn'?t work|not working)\b/i.test(line)) target = 'blockers';
    else if (/\b(decided|decision|agreed|approved|confirmed|chosen|chose|selected|will use|done|completed|finished)\b/i.test(line)) target = 'decisions';
    else if (/^(next|todo|to do|action)\b/i.test(line) ||
             /\b(next steps?|todo|to-do|pending|need to|needs to|must|should)\b/i.test(line) ||
             /\bwill (?:add|fix|build|test|write|send|check|update|create|implement|deploy|review)\b/i.test(line) ||
             /^(add|fix|build|test|write|send|check|update|create|implement|review|deploy|install|run|please)\b/i.test(line)) target = 'nextSteps';

    if (target) {
      seenClassified.add(norm);
      vaultPush(out[target], line, o.maxItemChars);
    } else if (line.length >= 12 && !/^(hi|hello|hey|thanks|thank you|ok|okay)\b/i.test(line)) {
      goalCandidates.push(line);
    }
  }

  if (!out.goal && goalCandidates.length) out.goal = vaultTruncate(goalCandidates[0], o.maxItemChars);
  for (const key of Object.keys(o.limits)) out[key] = out[key].slice(0, o.limits[key]);
  return out;
}

/**
 * makeBrief(text, from, opts) -> string
 * Same call shape as the current app code; opts is new and optional:
 * { template: 'Bug fix', maxChars, maxItemChars, includeFullContext, limits }.
 * Total length never exceeds maxChars (clamped to >= 300): FULL CONTEXT is
 * truncated first, then bullets are dropped from the longest sections.
 */
function makeBrief(text, from, opts) {
  const o = Object.assign({}, VAULT_BRIEF_DEFAULTS, opts || {});
  o.maxChars = Math.max(300, o.maxChars | 0 || VAULT_BRIEF_DEFAULTS.maxChars);
  const b = extractBrief(text, o);
  const clean = redactVaultSecrets(text).trim();
  const header = (o.template ? String(o.template).replace(/\s+/g, ' ').trim().slice(0, 40).toUpperCase() + ' — ' : '') +
    'CONTEXT TRANSFER BRIEF' +
    (from ? ' (from ' + String(from).replace(/\s+/g, ' ').trim().slice(0, 60) + ')' : '');

  const render = (data, context) => [
    header, '',
    'GOAL / TOPIC:', data.goal || '(write the goal)', '',
    'KEY DECISIONS:', ...(data.decisions.length ? data.decisions.map((d) => '- ' + d) : ['- (add decisions)']), '',
    'FILES:', ...(data.files.length ? data.files.map((f) => '- ' + f) : ['- (none found)']), '',
    'LINKS:', ...(data.links.length ? data.links.map((l) => '- ' + l) : ['- (none found)']), '',
    'NEXT STEPS:', ...(data.nextSteps.length ? data.nextSteps.map((n) => '- ' + n) : ['- (add next steps)']), '',
    'BLOCKERS:', ...(data.blockers.length ? data.blockers.map((n) => '- ' + n) : ['- (none noted)']), '',
    'OPEN QUESTIONS:', ...(data.questions.length ? data.questions.map((n) => '- ' + n) : ['- (none noted)']),
    ...(context === null ? [] : ['', 'FULL CONTEXT:', context]),
  ].join('\n');

  let brief = render(b, o.includeFullContext ? clean : null);
  if (brief.length <= o.maxChars) return brief;

  if (o.includeFullContext && clean) {                        // 1) trim context first
    const overhead = render(b, '').length;
    const marker = '\n[Full context truncated to fit ' + o.maxChars +
      ' characters — original was ' + clean.length + ' characters.]';
    const room = o.maxChars - overhead - marker.length;
    if (room > 0) return render(b, clean.slice(0, room).trimEnd() + marker);
    brief = render(b, null);                                  // 2) drop context entirely
    if (brief.length <= o.maxChars) return brief;
  }
  const data = JSON.parse(JSON.stringify(b));                 // 3) drop bullets, longest first
  const order = ['questions', 'blockers', 'nextSteps', 'decisions', 'links', 'files'];
  while (brief.length > o.maxChars) {
    const key = order.filter((k) => data[k].length)
      .sort((a, c) => data[c].length - data[a].length)[0];
    if (!key) break;
    data[key].pop();
    brief = render(data, null);
  }
  if (brief.length > o.maxChars) {                            // 4) last resort: shrink goal
    data.goal = vaultTruncate(data.goal, Math.max(40, data.goal.length - (brief.length - o.maxChars)));
    brief = render(data, null);
  }
  return brief.length <= o.maxChars ? brief : brief.slice(0, o.maxChars - 1) + '…';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { makeBrief, extractBrief, redactVaultSecrets, VAULT_BRIEF_DEFAULTS };
}

async function persistVault() {
  vaultItems = await api.vaultSave(vaultItems);
  renderVault();
  if (typeof refreshChecklist === 'function') refreshChecklist();
  if (typeof refreshStats === 'function') refreshStats();
}

function renderVault() {
  const list = $('vList');
  if (!list) return;
  list.innerHTML = '';
  if (!vaultItems.length) {
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'No saved briefs yet.';
    list.appendChild(p);
    return;
  }
  const q = ($('vSearch') && $('vSearch').value || '').trim();
  const shown = vaultSortItems(vaultItems.filter((item) =>
    searchMatches(`${item.title || ''} ${item.from || ''} ${item.brief || ''}`, q)),
  settings.vaultSort || 'newest');
  if (!shown.length) {
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'No briefs match your search — try fewer words.';
    list.appendChild(p);
    return;
  }
  shown.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'card vault-item';
    const title = document.createElement('h3');
    title.textContent = (item.pinned ? '★ ' : '') + (item.title || 'Brief');
    const svc = document.createElement('div');
    svc.className = 'svc';
    const versionCount = Array.isArray(item.versions) ? item.versions.length : 1;
    svc.textContent = `${new Date(item.at).toLocaleString()} · ` +
      `${wordCount(item.brief).toLocaleString()} words · local only · v${versionCount}` +
      (versionCount > 1 ? ` (${versionCount} versions)` : '');
    const row = document.createElement('div');
    row.className = 'row';
    const pinBtn = makeButton(item.pinned ? '★ Pinned' : '☆ Pin', '', async () => {
      const target = vaultItems.find((x) => x.id === item.id);
      if (!target) return;
      target.pinned = !target.pinned;
      await persistVault();
      announce(target.pinned ? 'Brief pinned to the top' : 'Brief unpinned');
    }, `${item.pinned ? 'Unpin brief' : 'Pin brief'} ${item.title || 'Brief'}`);
    pinBtn.setAttribute('aria-pressed', String(Boolean(item.pinned)));
    row.append(
      makeButton('Open', '', () => {
        $('vBrief').value = item.brief;
        $('vFrom').value = item.from || '';
        editingVaultId = item.id || null;
        updateVaultEditState();
        $('vBrief').focus();
        announce(`Editing saved brief ${item.title || 'Brief'}`);
      }, `Open brief ${item.title || 'Brief'} for editing`),
      makeButton('Copy', '', async () => {
        await api.copyText(item.brief);
        announce('Brief copied');
        alert('Brief copied. Paste it into the other profile.');
      }, `Copy brief ${item.title || 'Brief'}`),
      pinBtn,
      makeButton('Duplicate', '', async () => {
        if (vaultItems.length >= 200) {
          alert('Vault is full (200 briefs) — delete one first.');
          return;
        }
        const now = Date.now();
        vaultItems.unshift({
          title: `${item.title || 'Brief'} (copy)`.slice(0, 120),
          from: item.from || '', brief: item.brief, at: now, pinned: false,
          versions: [{ at: now, brief: String(item.brief).slice(0, 30000), from: item.from || '' }],
        });
        await persistVault();
        announce('Brief duplicated');
      }, `Duplicate brief ${item.title || 'Brief'}`),
      makeButton(t('history'), '', () => openVaultHistory(item.id),
        `${t('versionHistory')} for ${item.title || 'Brief'}`),
      makeButton('Delete', 'danger', async () => {
        if (!confirm('Delete this brief from this device?')) return;
        if (editingVaultId === item.id) editingVaultId = null;
        vaultItems = vaultItems.filter((x) => x.id !== item.id);
        await persistVault();
        updateVaultEditState();
      }, `Delete brief ${item.title || 'Brief'}`)
    );
    card.append(title, svc, row);
    list.appendChild(card);
  });
}

function updateVaultEditState() {
  const note = $('vEditState');
  if (!note) return;
  const item = editingVaultId
    ? vaultItems.find((x) => x.id === editingVaultId) : null;
  const count = item && Array.isArray(item.versions) ? item.versions.length : 1;
  note.textContent = item
    ? `Editing saved brief “${item.title}” (v${count}) — “Save to vault” ` +
      'adds a new version (last 20 kept); “Save as new brief” keeps both.'
    : '';
}

/** Save the brief box: new brief, or a new version of the edited one. */
async function saveVaultBrief(asNew) {
  const brief = $('vBrief').value.trim();
  if (!brief) {
    alert('Make a brief first.');
    return;
  }
  const from = $('vFrom').value.trim();
  const existing = !asNew && editingVaultId
    ? vaultItems.find((x) => x.id === editingVaultId) : null;
  if (existing) {
    if (existing.brief === brief) {
      alert('No changes since the latest version — nothing new to save.');
      return;
    }
    const now = Date.now();
    existing.versions = [...(existing.versions || []),
      { at: now, brief: brief.slice(0, 30000), from }].slice(-20);
    existing.brief = brief;
    existing.from = from;
    existing.at = now;
    vaultItems = [existing, ...vaultItems.filter((x) => x.id !== existing.id)];
    await persistVault();
    updateVaultEditState();
    announce(`Saved as version ${existing.versions.length}`);
    alert(`Saved as v${existing.versions.length} on this device only.`);
    return;
  }
  vaultItems.unshift({
    title: `${from || 'Brief'} — ${new Date().toLocaleDateString()}`,
    from,
    brief,
    at: Date.now(),
  });
  await persistVault();
  editingVaultId = vaultItems[0] ? vaultItems[0].id : null;
  updateVaultEditState();
  alert('Saved on this device only.');
}

function wireVault() {
  $('vMake').addEventListener('click', () => {
    const text = $('vText').value.trim();
    if (!text) {
      alert('Paste some conversation text first.');
      return;
    }
    editingVaultId = null;
    updateVaultEditState();
    $('vBrief').value = makeBrief(text, $('vFrom').value.trim());
  });

  $('vSave').addEventListener('click', () => saveVaultBrief(false));

  $('vCopy').addEventListener('click', async () => {
    const brief = $('vBrief').value.trim();
    if (!brief) {
      alert('Make a brief first.');
      return;
    }
    await api.copyText(brief);
    alert('Copied. Open the other profile and paste it as your first message.');
  });

  $('vExport').addEventListener('click', () => downloadJson('context-vault.json', vaultItems));

  $('vImportBtn').addEventListener('click', () => $('vImport').click());
  $('vImport').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data)) throw new Error('not a list');
      vaultItems = data.filter((x) => x && typeof x.brief === 'string');
      editingVaultId = null;
      await persistVault();
      updateVaultEditState();
      alert('Vault imported.');
    } catch {
      alert('That file is not a valid vault JSON.');
    }
    event.target.value = '';
  });
}

// ---------------------------------------------------------------------------
// Wiring + shortcuts
// ---------------------------------------------------------------------------

function wire() {
  // Skip link lands on whichever main view is actually visible.
  $('skipLink').addEventListener('click', (e) => {
    e.preventDefault();
    const view = mode === 'vault' ? $('vaultView')
      : mode === 'prompts' ? $('promptsView') : $('homeView');
    if (view) view.focus();
  });
  $('menuBtn').addEventListener('click', () => setDrawer(!drawerOpen));
  scrim.addEventListener('click', () => setDrawer(false));
  $('drawerAdd').addEventListener('click', () => openDialog(null));
  $('drawerVault').addEventListener('click', showVault);
  $('drawerHome').addEventListener('click', showHome);
  $('drawerTour').addEventListener('click', async () => { await reshowChecklist(); openTour(); });
  $('homeBtn').addEventListener('click', showHome);
  $('vaultBtn').addEventListener('click', showVault);
  $('cancelBtn').addEventListener('click', closeDialog);
  $('saveBtn').addEventListener('click', saveDialog);
  $('pname').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveDialog();
  });
  dialog.addEventListener('cancel', () => {
    editingId = null;
    syncOverlay();
  });
  // Debounce: rebuilding grid+drawer on every keystroke is wasted work.
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 90);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = displayProfiles()[0];
      if (first) openProfile(first.id);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const first = drawer.querySelector('.drawer-profile');
      if (first) first.focus();
    }
  });
  // Arrow-key navigation through the drawer profile list + Tab trap while
  // the drawer is open (focus must not wander into the page behind it).
  drawer.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && drawerOpen) {
      const focusables = [...drawer.querySelectorAll(
        'button:not([disabled]), input, [href], select, textarea')]
        .filter((node) => node.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...drawer.querySelectorAll('.drawer-profile')];
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    const next = items[(idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    if (next) next.focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerOpen) setDrawer(false);
  });

  $('motionBtn').addEventListener('click', async () => {
    await updateSettings({ reduceMotion: !settings.reduceMotion });
    announce(`Reduce motion ${settings.reduceMotion ? 'on' : 'off'}`);
  });
  $('textBtn').addEventListener('click', async () => {
    await updateSettings({ largeText: !settings.largeText });
    announce(`Larger text ${settings.largeText ? 'on' : 'off'}`);
  });
  $('tourBtn').addEventListener('click', async () => { await reshowChecklist(); openTour(); });
  $('tourBack').addEventListener('click', () => { tourIndex = Math.max(0, tourIndex - 1); renderTour(); });
  $('tourNext').addEventListener('click', async () => {
    if (tourIndex < TOUR.length - 1) {
      tourIndex += 1;
      renderTour();
      $('tourNext').focus();
    } else {
      await closeTour();
      if (!profiles.length) openDialog(null);
    }
  });
  $('tourSkip').addEventListener('click', closeTour);
  tourDialog.addEventListener('cancel', () => { closeTour(); });

  // Shortcuts arrive from the main process so they work even while a
  // profile page (not this shell) has keyboard focus.
  api.onShortcut(async (payload) => {
    if (!payload || dialog.open || tourDialog.open) return;
    const searchDialog = $('globalSearchDialog');
    if (searchDialog && searchDialog.open && payload.type !== 'drawer') return;
    if (payload.type === 'macro') {
      await runMacro(payload.macroId);
    } else if (payload.type === 'switch') {
      const target = profiles[payload.index];
      if (target) {
        cycle = null;
        await openProfile(target.id);
      }
    } else if (payload.type === 'cycle') {
      await cycleProfile(payload.direction || 1);
    } else if (payload.type === 'previous') {
      await previousProfile();
    } else if (payload.type === 'search') {
      await setDrawer(true, true);
    } else if (payload.type === 'drawer') {
      await setDrawer(!drawerOpen);
    } else if (payload.type === 'global-search') {
      await openGlobalSearch();
    } else if (payload.type === 'vault') {
      await showVault();
    } else if (payload.type === 'prompts') {
      await showPrompts();
    } else if (payload.type === 'home') {
      await showHome();
    } else if (payload.type === 'new-profile') {
      await openDialog(null);
    }
  });
}

async function init() {
  buildExtraUi();
  wire();
  wireVault();
  wireBackup();
  wireExtra();
  [profiles, vaultItems, promptItems, macroItems, settings] = await Promise.all([
    api.listProfiles(), api.vaultLoad(), api.promptsLoad(),
    api.macrosLoad(), api.getSettings(),
  ]);
  await Promise.all([refreshHealth(), refreshStats(), refreshAppInfo(), refreshChecklist()]);
  // Respect the OS preference on first run.
  if (!settings.onboarded && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    settings = await api.setSettings({ reduceMotion: true });
  }
  applySettings();
  render();
  renderVault();
  renderPrompts();
  renderMacros();
  await syncOverlay();
  if (!settings.onboarded) await openTour();
}

// ---------------------------------------------------------------------------
// Extra desktop features (injected UI — renderer/index.html stays untouched):
// prompt library + snippets, global search, local stats, profile health,
// custom accent / font size / compact, vault Markdown export, update check.
// All data goes through the preload bridge; main validates everything.
// ---------------------------------------------------------------------------

let promptItems = [];
let macroItems = [];
let editingMacroId = null;
let healthList = [];
let healthById = new Map();
let statsCache = null;
let appInfoCache = null;
let updateResultCache = null;
let editingPromptId = null;
let promptKindFilter = 'all';
let globalSearchResults = [];
let globalSearchIndex = -1;

let checklistCache = null;

/* Wave6 local mirrors of the main-process helpers (main stays
   authoritative for global search, storage and secret-guarding). */
function searchNormalize(text) {
  return String(text == null ? '' : text).normalize('NFKD')
    .replace(/[\u0300-\u036f\u200b-\u200d\ufeff]/g, '').toLowerCase();
}
function searchMatches(text, query) {
  const tokens = [...new Set(searchNormalize(query).split(/\s+/).filter(Boolean))].slice(0, 8);
  if (!tokens.length) return true;
  const hay = searchNormalize(text);
  return tokens.every((t) => hay.includes(t));
}
function wordCount(text) {
  const t = String(text == null ? '' : text).trim();
  return t ? t.split(/\s+/).length : 0;
}
function vaultSortItems(items, mode) {
  const by = {
    newest: (a, b) => (b.at || 0) - (a.at || 0),
    oldest: (a, b) => (a.at || 0) - (b.at || 0),
    title: (a, b) => String(a.title || '').localeCompare(String(b.title || '')),
    largest: (a, b) => String(b.brief || '').length - String(a.brief || '').length,
  };
  const cmp = by[mode] || by.newest;
  return [...items].sort((a, b) =>
    ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || cmp(a, b));
}
function librarySortItems(items, mode) {
  const by = {
    used: (a, b) => ((b.lastUsedAt || 0) - (a.lastUsedAt || 0)) ||
      ((b.createdAt || 0) - (a.createdAt || 0)),
    copied: (a, b) => ((b.useCount || 0) - (a.useCount || 0)) ||
      ((b.lastUsedAt || 0) - (a.lastUsedAt || 0)),
    newest: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
    title: (a, b) => String(a.title || '').localeCompare(String(b.title || '')),
  };
  const cmp = by[mode] || by.used;
  return [...items].sort((a, b) =>
    ((b.favorite ? 1 : 0) - (a.favorite ? 1 : 0)) ||
    ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || cmp(a, b));
}

const STARTER_PROMPTS = [
  { kind: 'prompt', title: 'Explain like I am learning', category: 'Study', tags: ['study'],
    body: 'Explain {{topic}} step by step with one simple example, then ask me 3 practice questions. Keep it in plain English.' },
  { kind: 'prompt', title: 'Debug my code', category: 'Coding', tags: ['coding', 'debug'],
    body: 'Here is my code:\n\n{{code}}\n\nThe problem is: {{problem}}\n\nFind the bug, explain why it happens, and give the smallest fix.' },
  { kind: 'prompt', title: 'Summarize and action items', category: 'Work', tags: ['summary'],
    body: 'Summarize the following in 5 bullets, then list action items with owners and deadlines:\n\n{{text}}' },
  { kind: 'prompt', title: 'Improve my writing', category: 'Writing', tags: ['writing'],
    body: 'Rewrite this to be clear and natural, keeping my meaning and tone. Show the rewrite first, then 3 short notes on what you changed:\n\n{{draft}}' },
  { kind: 'snippet', title: 'Be concise', category: 'Style', tags: ['style'],
    body: 'Answer concisely. No filler, no repeating my question. Use bullets where helpful.' },
  { kind: 'snippet', title: 'Show your reasoning steps', category: 'Style', tags: ['style'],
    body: 'Think step by step, show each step briefly, then give the final answer separately.' },
  { kind: 'snippet', title: 'Ask before assuming', category: 'Style', tags: ['style'],
    body: 'If anything is ambiguous, ask me one clarifying question before answering.' },
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Tag a dynamically built label for the Bangla/English toggle. */
function i18nNode(node, key) {
  node.dataset.i18n = key;
  node.textContent = t(key);
  return node;
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type: type || 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function buildExtraUi() {
  // Top bar: Search + Prompts buttons (before the active-profile label).
  const topbar = document.querySelector('.topbar');
  const activeName = $('activeName');
  const searchBtn = makeButton(t('search'), 'topbar-btn', () => openGlobalSearch(),
    'Global search across profiles, vault and prompts (Ctrl+Shift+K)');
  searchBtn.id = 'globalSearchBtn';
  searchBtn.dataset.i18n = 'search';
  const promptsBtn = makeButton(t('prompts'), 'topbar-btn', () => showPrompts(),
    'Prompt library and snippets (Ctrl+Shift+P)');
  promptsBtn.id = 'promptsBtn';
  promptsBtn.dataset.i18n = 'prompts';
  const nav = topbar.querySelector('.topbar-nav');
  if (nav) nav.append(searchBtn, promptsBtn);
  else topbar.insertBefore(searchBtn, activeName), topbar.insertBefore(promptsBtn, activeName);

  // Drawer links + updated shortcut note.
  const drawerVault = $('drawerVault');
  const drawerPrompts = makeButton(t('promptLibrary'), 'drawer-link', () => showPrompts());
  drawerPrompts.id = 'drawerPrompts';
  drawerPrompts.dataset.i18n = 'promptLibrary';
  const drawerSearch = makeButton(t('globalSearch'), 'drawer-link', () => openGlobalSearch());
  drawerSearch.id = 'drawerGlobalSearch';
  drawerSearch.dataset.i18n = 'globalSearch';
  drawerVault.after(drawerPrompts, drawerSearch);
  const shortcutsNote = document.querySelector('.drawer .shortcuts');
  if (shortcutsNote) {
    shortcutsNote.textContent +=
      ' · Ctrl+Shift+K global search · Ctrl+Shift+V vault · Ctrl+Shift+P prompts' +
      ' · Ctrl+Shift+H home · Ctrl+N new profile · ? shortcut help';
  }

  // Vault: Markdown export button next to the JSON one.
  const vaultMdBtn = makeButton(t('exportVaultMd'), '', () => exportVaultMarkdown());
  vaultMdBtn.id = 'vExportMd';
  vaultMdBtn.dataset.i18n = 'exportVaultMd';
  $('vExport').after(vaultMdBtn);

  // Vault history: edit-state note + "Save as new brief" next to Save.
  const editNote = el('p', 'note');
  editNote.id = 'vEditState';
  editNote.setAttribute('aria-live', 'polite');
  $('vBrief').before(editNote);
  const saveNewBtn = makeButton(t('saveAsNewBrief'), '',
    () => saveVaultBrief(true), t('saveAsNewBrief'));
  saveNewBtn.id = 'vSaveNew';
  saveNewBtn.dataset.i18n = 'saveAsNewBrief';
  $('vSave').after(saveNewBtn);

  // Vault: search + sort for saved briefs (pinned briefs stay on top).
  const vaultTools = el('div', 'row extra-row vault-tools');
  const vSearch = el('input');
  vSearch.id = 'vSearch';
  vSearch.type = 'search';
  vSearch.placeholder = 'Search title or brief text… (multiple words all must match)';
  vSearch.setAttribute('aria-label', 'Search saved vault briefs');
  vSearch.autocomplete = 'off';
  let vSearchTimer = null;
  vSearch.addEventListener('input', () => {
    clearTimeout(vSearchTimer);
    vSearchTimer = setTimeout(renderVault, 90);
  });
  const vSortLabel = i18nNode(el('label', 'inline-label'), 'sortVault');
  vSortLabel.htmlFor = 'vSort';
  const vSort = el('select', 'inline-select');
  vSort.id = 'vSort';
  vSort.setAttribute('aria-label', 'Sort saved briefs');
  [['newest', 'Newest first'], ['oldest', 'Oldest first'],
    ['title', 'Title A–Z'], ['largest', 'Largest first']]
    .forEach(([value, label]) => {
      const option = el('option', '', label);
      option.value = value;
      vSort.appendChild(option);
    });
  vSort.value = settings.vaultSort || 'newest';
  vSort.addEventListener('change', async () => {
    await updateSettings({ vaultSort: vSort.value });
    renderVault();
  });
  vaultTools.append(vSearch, vSortLabel, vSort);
  const vaultPinNote = el('p', 'note', '★ Pin a brief to keep it on top in every sort.');
  $('vList').before(vaultTools, vaultPinNote);

  buildPromptsView();
  buildHomeExtras();
  buildGlobalSearchDialog();
  buildShortcutsDialog();
}

function buildPromptsView() {
  // Not a second <main>: homeView is the one main landmark; this is a region.
  const view = el('div', 'view');
  view.id = 'promptsView';
  view.hidden = true;
  view.tabIndex = -1;
  view.setAttribute('role', 'region');
  view.setAttribute('aria-labelledby', 'promptsTitle');
  const section = el('section', 'vault');
  const promptsTitle = el('h2', '', t('promptLibraryTitle'));
  promptsTitle.id = 'promptsTitle';
  promptsTitle.dataset.i18n = 'promptLibraryTitle';
  section.append(
    promptsTitle,
    el('p', 'note',
      'Reusable prompts and short snippets, stored on this device only. ' +
      'Copy one and paste it into any profile — the app never types into a profile page for you. ' +
      'Use {{variable}} placeholders and you will be asked to fill them in when copying.')
  );
  const search = el('input');
  search.id = 'promptSearch';
  search.type = 'search';
  search.placeholder = 'Search prompts, snippets, categories or tags';
  search.setAttribute('aria-label', 'Search prompts and snippets');
  search.autocomplete = 'off';
  const libTools = el('div', 'row extra-row');
  const libSortLabel = i18nNode(el('label', 'inline-label'), 'sortLibrary');
  libSortLabel.htmlFor = 'libSort';
  const libSort = el('select', 'inline-select');
  libSort.id = 'libSort';
  libSort.setAttribute('aria-label', 'Sort prompt and snippet library');
  [['used', 'Recently used'], ['copied', 'Most copied'],
    ['newest', 'Newest first'], ['title', 'Title A–Z']]
    .forEach(([value, label]) => {
      const option = el('option', '', label);
      option.value = value;
      libSort.appendChild(option);
    });
  libSort.value = settings.librarySort || 'used';
  libSort.addEventListener('change', async () => {
    await updateSettings({ librarySort: libSort.value });
    renderPrompts();
  });
  const libFavOnly = makeButton(t('favoritesOnly'), '', async () => {
    await updateSettings({ libraryFavOnly: !settings.libraryFavOnly });
    renderPrompts();
  });
  libFavOnly.id = 'libFavOnly';
  libFavOnly.dataset.i18n = 'favoritesOnly';
  libFavOnly.setAttribute('aria-pressed', String(Boolean(settings.libraryFavOnly)));
  libTools.append(libSortLabel, libSort, libFavOnly,
    el('span', 'note', '★ favorites stay on top; remembered variable values ' +
      'stay on this device (never secret-looking ones).'));
  const chips = el('div', 'chips');
  chips.id = 'promptKindChips';
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Filter by kind');

  const formTitle = el('h3', 'saved-title', 'Add a prompt or snippet');
  formTitle.id = 'promptFormTitle';
  const kindLabel = el('label', '', 'Kind');
  kindLabel.htmlFor = 'promptKind';
  const kind = el('select');
  kind.id = 'promptKind';
  [['prompt', 'Prompt (full reusable message)'], ['snippet', 'Snippet (short reusable text)']]
    .forEach(([value, label]) => {
      const option = el('option', '', label);
      option.value = value;
      kind.appendChild(option);
    });
  const titleLabel = el('label', '', 'Title');
  titleLabel.htmlFor = 'promptTitle';
  const title = el('input');
  title.id = 'promptTitle';
  title.placeholder = 'e.g. Debug my code';
  title.maxLength = 120;
  const catLabel = el('label', '', 'Category (optional)');
  catLabel.htmlFor = 'promptCategory';
  const category = el('input');
  category.id = 'promptCategory';
  category.placeholder = 'e.g. Study, Coding, Writing';
  category.maxLength = 40;
  const tagsLabel = el('label', '', 'Tags (optional, comma separated)');
  tagsLabel.htmlFor = 'promptTags';
  const tags = el('input');
  tags.id = 'promptTags';
  tags.placeholder = 'e.g. exams, coding';
  tags.maxLength = 120;
  const bodyLabel = el('label', '', 'Text — use {{variable}} for fill-in parts');
  bodyLabel.htmlFor = 'promptBody';
  const body = el('textarea');
  body.id = 'promptBody';
  body.rows = 6;
  body.placeholder = 'Explain {{topic}} step by step…';
  const pinnedLabel = el('label', 'check');
  const pinned = el('input');
  pinned.type = 'checkbox';
  pinned.id = 'promptPinned';
  pinnedLabel.append(pinned, document.createTextNode(' Pin to top'));
  const favoriteLabel = el('label', 'check');
  const favorite = el('input');
  favorite.type = 'checkbox';
  favorite.id = 'promptFavorite';
  favoriteLabel.append(favorite, document.createTextNode(' ★ Favorite (stays on top)'));
  const formRow = el('div', 'row');
  const saveBtn = makeButton('Save prompt', 'primary', () => savePromptFromForm());
  saveBtn.id = 'promptSave';
  const clearBtn = makeButton('Clear form', '', () => clearPromptForm());
  formRow.append(saveBtn, clearBtn);

  const toolsRow = el('div', 'row');
  const starterBtn = makeButton('Add starter pack', '', () => addStarterPrompts());
  const exportBtn = makeButton('Export library Markdown', '', () => exportPromptsMarkdown());
  const packExportBtn = makeButton(t('exportPromptPack'), '',
    () => exportPromptPack(), t('exportPromptPack'));
  packExportBtn.id = 'packExport';
  packExportBtn.dataset.i18n = 'exportPromptPack';
  const packImportBtn = makeButton(t('importPromptPack'), '',
    () => $('packImport').click(), t('importPromptPack'));
  packImportBtn.id = 'packImportBtn';
  packImportBtn.dataset.i18n = 'importPromptPack';
  const packFile = el('input');
  packFile.id = 'packImport';
  packFile.type = 'file';
  packFile.accept = 'application/json';
  packFile.hidden = true;
  packFile.setAttribute('aria-label', t('choosePromptPackFile'));
  packFile.dataset.i18nAria = 'choosePromptPackFile';
  packFile.addEventListener('change', () => importPromptPackFile(packFile));
  toolsRow.append(starterBtn, exportBtn, packExportBtn, packImportBtn, packFile);
  const packStatus = el('p', 'note');
  packStatus.id = 'packStatus';
  packStatus.setAttribute('aria-live', 'polite');

  const listTitle = el('h3', 'saved-title', t('savedPrompts'));
  listTitle.dataset.i18n = 'savedPrompts';
  const list = el('div');
  list.id = 'promptList';
  section.append(search, chips, libTools, formTitle, kindLabel, kind, titleLabel, title,
    catLabel, category, tagsLabel, tags, bodyLabel, body, pinnedLabel, favoriteLabel, formRow,
    toolsRow, packStatus, listTitle, list);
  view.appendChild(section);
  document.body.insertBefore(view, $('profilePlaceholder'));
}

function buildHomeExtras() {
  const home = $('homeView');

  // Update banner (hidden unless a newer release was found and not dismissed).
  const banner = el('div', 'update-banner');
  banner.id = 'updateBanner';
  banner.hidden = true;
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Update available');
  home.insertBefore(banner, home.firstChild);

  // Health + stats go right after the profile grid, before Appearance.
  const appearance = $('settingsTitle').closest('section');

  // Getting-started checklist (resumable; auto-detects progress).
  const checklist = el('section');
  checklist.id = 'checklistSection';
  checklist.hidden = true;
  const checklistTitle = i18nNode(el('h2'), 'gettingStarted');
  checklistTitle.id = 'checklistTitle';
  checklist.setAttribute('aria-labelledby', 'checklistTitle');
  const checklistNote = el('p', 'note');
  checklistNote.id = 'checklistNote';
  const checklistBar = el('div', 'check-progress');
  checklistBar.id = 'checklistBar';
  checklistBar.setAttribute('role', 'progressbar');
  checklistBar.setAttribute('aria-label', 'Getting started progress');
  checklistBar.setAttribute('aria-valuemin', '0');
  checklistBar.setAttribute('aria-valuemax', '100');
  checklistBar.setAttribute('aria-valuenow', '0');
  checklistBar.appendChild(el('span'));
  const checklistSteps = el('div');
  checklistSteps.id = 'checklistSteps';
  const checklistRow = el('div', 'row');
  const checklistDismiss = makeButton(t('hideChecklist'), '', async () => {
    await updateSettings({ checklistDismissed: true });
    extraHomeSignature = '';
    renderExtraHome();
    announce('Checklist hidden — replay the welcome tour to bring it back');
  });
  checklistDismiss.id = 'checklistDismiss';
  checklistDismiss.dataset.i18n = 'hideChecklist';
  checklistRow.appendChild(checklistDismiss);
  checklist.append(checklistTitle, checklistNote, checklistBar,
    checklistSteps, checklistRow);
  home.insertBefore(checklist, appearance);

  const health = el('section');
  health.id = 'healthSection';
  health.append(
    i18nNode(el('h2'), 'profileHealth'),
    el('p', 'note',
      'The app never reads your cookies, so it cannot know if a site still has you signed in. ' +
      'This shows each profile’s isolated session-partition age and when it was last opened — ' +
      'a reminder to re-check or clear data, not an expiry claim.')
  );
  const healthBody = el('div');
  healthBody.id = 'healthBody';
  health.appendChild(healthBody);
  home.insertBefore(health, appearance);

  const stats = el('section');
  stats.id = 'statsSection';
  stats.append(
    i18nNode(el('h2'), 'localStats'),
    el('p', 'note',
      'Counted on this device only. No telemetry, nothing is uploaded. ' +
      'Streaks count local calendar days on which you opened a profile.')
  );
  const statsBody = el('div');
  statsBody.id = 'statsBody';
  const statsRow = el('div', 'row');
  const resetBtn = makeButton(t('resetStats'), 'danger', async () => {
    if (!confirm('Reset all local usage stats on this device?')) return;
    statsCache = await api.resetStats();
    extraHomeSignature = '';
    renderExtraHome();
    announce('Local stats reset');
  });
  resetBtn.dataset.i18n = 'resetStats';
  const csvBtn = makeButton(t('exportStatsCsv'), '', async () => {
    if (!statsCache || !statsCache.totalOpens) {
      alert('No daily counts yet — open a profile first.');
      return;
    }
    const csv = await api.statsCsv();
    downloadText('multi-ai-switcher-stats.csv', csv, 'text/csv;charset=utf-8');
    announce('Stats CSV downloaded (dates and counts only)');
  });
  csvBtn.id = 'statCsv';
  csvBtn.dataset.i18n = 'exportStatsCsv';
  statsRow.append(csvBtn, resetBtn);
  stats.append(statsBody, statsRow);
  home.insertBefore(stats, appearance);

  // Keyboard macros section (form + list; logic in renderMacros/runMacro).
  home.insertBefore(buildMacrosSection(), appearance);

  // Appearance extras: custom accent, font size, compact, reminders, tray, updates.
  const extras = el('div');
  extras.id = 'appearanceExtras';
  const accentRow = el('div', 'row extra-row');
  const colorLabel = el('label', 'inline-label', 'Custom accent');
  colorLabel.htmlFor = 'customAccentInput';
  const color = el('input');
  color.type = 'color';
  color.id = 'customAccentInput';
  color.value = settings.customAccent || '#7fc7a5';
  color.setAttribute('aria-label', 'Pick a custom accent colour');
  const colorBtn = makeButton('Use custom accent', '', async () => {
    await updateSettings({ accent: 'custom', customAccent: color.value });
    announce('Custom accent applied');
  });
  accentRow.append(colorLabel, color, colorBtn);

  const fontRow = el('div', 'row extra-row');
  const fontLabel = el('label', 'inline-label', 'Font size');
  fontLabel.htmlFor = 'fontScaleSelect';
  const fontSelect = el('select', 'inline-select');
  fontSelect.id = 'fontScaleSelect';
  [[90, 'Small (90%)'], [100, 'Normal (100%)'], [110, 'Large (110%)'], [125, 'Extra large (125%)']]
    .forEach(([value, label]) => {
      const option = el('option', '', label);
      option.value = String(value);
      fontSelect.appendChild(option);
    });
  fontSelect.addEventListener('change', async () => {
    await updateSettings({ fontScale: Number(fontSelect.value) });
    announce(`Font size ${fontSelect.value}%`);
  });
  const compactBtn = makeButton('Compact layout', '', async () => {
    await updateSettings({ compact: !settings.compact });
    announce(`Compact layout ${settings.compact ? 'on' : 'off'}`);
  });
  compactBtn.id = 'compactBtn';
  compactBtn.setAttribute('aria-pressed', 'false');
  fontRow.append(fontLabel, fontSelect, compactBtn);

  const reminderRow = el('div', 'row extra-row');
  const reminderLabel = el('label', 'inline-label', 'Session-age reminder');
  reminderLabel.htmlFor = 'reminderSelect';
  const reminderSelect = el('select', 'inline-select');
  reminderSelect.id = 'reminderSelect';
  [[0, 'Off'], [30, 'After 30 days'], [60, 'After 60 days'], [90, 'After 90 days'], [180, 'After 180 days']]
    .forEach(([value, label]) => {
      const option = el('option', '', label);
      option.value = String(value);
      reminderSelect.appendChild(option);
    });
  reminderSelect.addEventListener('change', async () => {
    await updateSettings({ sessionReminderDays: Number(reminderSelect.value) });
    await refreshHealth();
    render();
  });
  reminderRow.append(reminderLabel, reminderSelect);

  const trayRow = el('div', 'row extra-row');
  const trayBtn = makeButton('Minimize to tray on close', '', async () => {
    await updateSettings({ minimizeToTray: !settings.minimizeToTray });
    announce(`Minimize to tray ${settings.minimizeToTray ? 'on — use tray Quit to exit' : 'off'}`);
  });
  trayBtn.id = 'trayBtn';
  trayBtn.setAttribute('aria-pressed', 'false');
  const launchBtn = makeButton('Check for updates on launch', '', async () => {
    await updateSettings({ checkUpdatesOnLaunch: !settings.checkUpdatesOnLaunch });
    announce(`Update check on launch ${settings.checkUpdatesOnLaunch ? 'on' : 'off'}`);
  });
  launchBtn.id = 'launchUpdateBtn';
  launchBtn.setAttribute('aria-pressed', 'true');
  trayRow.append(trayBtn, launchBtn);

  // Language: English default, Bangla for main UI labels (opt-in).
  const languageRow = el('div', 'row extra-row');
  const languageLabel = i18nNode(el('label', 'inline-label'), 'language');
  languageLabel.htmlFor = 'languageSelect';
  const languageSelect = el('select', 'inline-select');
  languageSelect.id = 'languageSelect';
  [['en', 'English'], ['bn', 'বাংলা (Bangla)']].forEach(([value, label]) => {
    const option = el('option', '', label);
    option.value = value;
    languageSelect.appendChild(option);
  });
  languageSelect.addEventListener('change', async () => {
    await updateSettings({ language: languageSelect.value });
    announce(languageSelect.value === 'bn'
      ? 'ভাষা বাংলা করা হয়েছে (প্রধান লেবেল)'
      : 'Language set to English');
  });
  languageRow.append(languageLabel, languageSelect);

  // Auto-launch: off by default; main applies the OS login item only on
  // this explicit toggle and reports platform support honestly.
  const autoLaunchRow = el('div', 'row extra-row');
  const autoLaunchBtn = makeButton(t('autoLaunch'), '', async () => {
    await updateSettings({ autoLaunch: !settings.autoLaunch });
    await refreshAppInfo();
    const status = appInfoCache && appInfoCache.autoLaunch;
    announce(status && !status.supported
      ? `Auto-launch unavailable here: ${status.reason}`
      : `Start at login ${settings.autoLaunch ? 'on' : 'off'}`);
  });
  autoLaunchBtn.id = 'autoLaunchBtn';
  autoLaunchBtn.dataset.i18n = 'autoLaunch';
  autoLaunchBtn.setAttribute('aria-pressed', 'false');
  autoLaunchBtn.setAttribute('aria-describedby', 'autoLaunchStatus');
  const autoLaunchStatus = el('p', 'note');
  autoLaunchStatus.id = 'autoLaunchStatus';
  autoLaunchStatus.setAttribute('role', 'status');
  autoLaunchRow.append(autoLaunchBtn, autoLaunchStatus);

  extras.append(accentRow, fontRow, reminderRow, trayRow, languageRow, autoLaunchRow);
  appearance.appendChild(extras);

  // Updates section (check + notify only).
  const updates = el('section');
  updates.id = 'updatesSection';
  updates.append(
    i18nNode(el('h2'), 'updates'),
    el('p', 'note',
      'Checks the GitHub releases page for a newer version and tells you. ' +
      'Nothing is ever downloaded or installed silently — you open the release page and install it yourself.')
  );
  const versionLine = el('p', 'note');
  versionLine.id = 'versionLine';
  const status = el('p', 'note');
  status.id = 'updateStatus';
  status.setAttribute('role', 'status');
  const row = el('div', 'row');
  const checkBtn = makeButton(t('checkUpdates'), 'primary', () => checkUpdatesUi());
  checkBtn.id = 'checkUpdatesBtn';
  checkBtn.dataset.i18n = 'checkUpdates';
  const openBtn = makeButton(t('openReleasePage'), '', () => api.openUpdatePage());
  openBtn.id = 'openReleaseBtn';
  openBtn.dataset.i18n = 'openReleasePage';
  openBtn.hidden = true;
  row.append(checkBtn, openBtn);
  updates.append(versionLine, status, row);
  home.appendChild(updates);

  // Shortcuts reference.
  const shortcuts = el('section');
  shortcuts.append(i18nNode(el('h2'), 'keyboardShortcuts'));
  const list = el('ul', 'shortcut-list');
  [
    'Ctrl/Cmd+1–9 — switch to profile by position',
    'Ctrl+Tab / Ctrl+Shift+Tab — cycle recent profiles',
    'Ctrl/Cmd+` — previous profile',
    'Ctrl/Cmd+K — search profiles · Ctrl/Cmd+B — switch menu',
    'Ctrl/Cmd+Shift+K — global search (profiles, vault, prompts)',
    'Ctrl/Cmd+Shift+V — Context Vault · Ctrl/Cmd+Shift+P — Prompt Library',
    'Ctrl/Cmd+Shift+H — home · Ctrl/Cmd+N — new profile',
    '? — this shortcut help · Esc — close menu/dialog',
  ].forEach((line) => list.appendChild(el('li', '', line)));
  const macroLines = el('ul', 'shortcut-list');
  macroLines.id = 'macroShortcutLines';
  shortcuts.append(list, macroLines);
  home.appendChild(shortcuts);
}

// ---------------------------------------------------------------------------
// Keyboard macros UI. A macro runs one app action (open profile / copy a
// prompt to the clipboard / jump to a view) — it never types into a
// profile page. Main validates combos (no built-in/editing shortcuts).
// ---------------------------------------------------------------------------

const MACRO_ACTION_LABELS = {
  'open-profile': 'Open profile',
  'copy-prompt': 'Copy prompt/snippet',
  home: 'Go to Profiles (home)',
  vault: 'Go to Context Vault',
  prompts: 'Go to Prompt Library',
  'global-search': 'Open global search',
  drawer: 'Toggle switch menu',
  previous: 'Previous profile',
  cycle: 'Cycle recent profiles',
};

function buildMacrosSection() {
  const section = el('section');
  section.id = 'macrosSection';
  section.setAttribute('aria-labelledby', 'macrosTitle');
  const title = i18nNode(el('h2'), 'keyboardMacros');
  title.id = 'macrosTitle';
  section.append(
    title,
    el('p', 'note',
      'Bind a key combo to an app action: open a profile, copy a prompt/snippet ' +
      'to the clipboard, or jump to a view. Macros work while a profile page has ' +
      'focus, never type into the page, and cannot reuse built-in shortcuts ' +
      '(Ctrl+1–9, Ctrl+K, …) or editing keys (Ctrl+C/V/…). Combo needs Ctrl, Cmd or Alt.')
  );

  const formTitle = el('h3', 'saved-title', 'Add a macro');
  formTitle.id = 'macroFormTitle';
  const nameLabel = el('label', '', 'Macro name');
  nameLabel.htmlFor = 'macroName';
  const name = el('input');
  name.id = 'macroName';
  name.placeholder = 'e.g. Open Muse — Study';
  name.maxLength = 60;
  name.autocomplete = 'off';

  const comboLabel = el('label', '', 'Key combo');
  comboLabel.htmlFor = 'macroCombo';
  const comboRow = el('div', 'row extra-row');
  const combo = el('input', 'macro-combo');
  combo.id = 'macroCombo';
  combo.placeholder = 'e.g. ctrl+shift+m';
  combo.autocomplete = 'off';
  combo.setAttribute('aria-describedby', 'macroComboHint');
  const recordBtn = makeButton('Record keys', '', () => recordMacroCombo());
  recordBtn.id = 'macroRecord';
  comboRow.append(combo, recordBtn);
  const comboHint = el('p', 'note field-hint',
    'Type a combo like ctrl+shift+m or alt+1, or press Record keys then the combo. Esc cancels recording.');
  comboHint.id = 'macroComboHint';

  const actionLabel = el('label', '', 'Action');
  actionLabel.htmlFor = 'macroAction';
  const action = el('select');
  action.id = 'macroAction';
  Object.entries(MACRO_ACTION_LABELS).forEach(([value, label]) => {
    const option = el('option', '', label);
    option.value = value;
    action.appendChild(option);
  });
  action.addEventListener('change', syncMacroTargetVisibility);

  const targetLabel = el('label', '', 'Target');
  targetLabel.htmlFor = 'macroTarget';
  targetLabel.id = 'macroTargetLabel';
  const target = el('select');
  target.id = 'macroTarget';

  const enabledLabel = el('label', 'check');
  const enabled = el('input');
  enabled.type = 'checkbox';
  enabled.id = 'macroEnabled';
  enabled.checked = true;
  enabledLabel.append(enabled, document.createTextNode(' Enabled'));

  const formRow = el('div', 'row');
  const saveBtn = makeButton('Save macro', 'primary', () => saveMacroFromForm());
  saveBtn.id = 'macroSave';
  const clearBtn = makeButton('Clear form', '', () => clearMacroForm());
  formRow.append(saveBtn, clearBtn);

  const listTitle = el('h3', 'saved-title', 'Your macros (this device only)');
  const list = el('div');
  list.id = 'macroList';

  section.append(formTitle, nameLabel, name, comboLabel, comboRow, comboHint,
    actionLabel, action, targetLabel, target, enabledLabel, formRow,
    listTitle, list);
  return section;
}

function syncMacroTargetVisibility() {
  const action = $('macroAction');
  if (!action) return;
  const needsTarget = action.value === 'open-profile' || action.value === 'copy-prompt';
  $('macroTarget').hidden = !needsTarget;
  $('macroTargetLabel').hidden = !needsTarget;
  if (needsTarget) renderMacroTargets();
}

function renderMacroTargets() {
  const target = $('macroTarget');
  const action = $('macroAction');
  if (!target || !action) return;
  const previous = target.value;
  target.innerHTML = '';
  const items = action.value === 'open-profile'
    ? profiles.map((p) => [p.id, `${p.favorite ? '★ ' : ''}${p.name} (${p.service})`])
    : promptItems.map((p) => [p.id, `${p.title} (${p.kind})`]);
  if (!items.length) {
    const option = el('option', '',
      action.value === 'open-profile' ? 'No profiles yet' : 'No prompts yet');
    option.value = '';
    target.appendChild(option);
    return;
  }
  items.forEach(([value, label]) => {
    const option = el('option', '', label);
    option.value = value;
    target.appendChild(option);
  });
  if (items.some(([value]) => value === previous)) target.value = previous;
}

function clearMacroForm() {
  editingMacroId = null;
  if (!$('macroName')) return;
  $('macroFormTitle').textContent = 'Add a macro';
  $('macroSave').textContent = 'Save macro';
  $('macroName').value = '';
  $('macroCombo').value = '';
  $('macroAction').value = 'open-profile';
  $('macroEnabled').checked = true;
  syncMacroTargetVisibility();
}

async function saveMacroFromForm() {
  const combo = $('macroCombo').value.trim().toLowerCase();
  if (!combo) {
    alert('Give the macro a key combo first, e.g. ctrl+shift+m.');
    $('macroCombo').focus();
    return;
  }
  try {
    macroItems = await api.macroSave({
      id: editingMacroId || undefined,
      name: $('macroName').value.trim() || 'Macro',
      combo,
      action: $('macroAction').value,
      targetId: $('macroTarget').value || '',
      enabled: $('macroEnabled').checked,
    });
  } catch (err) {
    alert(`Could not save macro: ${err.message || err}`);
    return;
  }
  clearMacroForm();
  renderMacros();
  refreshStats();
  announce('Macro saved');
}

/** Capture the next combo keypress into the combo field. */
function recordMacroCombo() {
  const comboInput = $('macroCombo');
  const recordBtn = $('macroRecord');
  comboInput.value = '';
  comboInput.placeholder = 'Press the combo now… (Esc cancels)';
  recordBtn.disabled = true;
  announce('Recording: press the key combo now, or Esc to cancel');
  // Tell main to stand down so the combo reaches us instead of firing.
  api.setMacroRecording(true).catch(() => {});
  const finish = () => {
    api.setMacroRecording(false).catch(() => {});
    document.removeEventListener('keydown', onKey, true);
    comboInput.placeholder = 'e.g. ctrl+shift+m';
    recordBtn.disabled = false;
    comboInput.focus();
  };
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      finish();
      announce('Macro recording cancelled');
      return;
    }
    const key = String(e.key || '').toLowerCase();
    if (['control', 'meta', 'alt', 'shift'].includes(key)) return; // wait for the real key
    const mods = [];
    if (e.ctrlKey) mods.push('ctrl');
    if (e.metaKey) mods.push('cmd');
    if (e.altKey) mods.push('alt');
    if (e.shiftKey) mods.push('shift');
    if (!mods.length) {
      announce('Combo needs Ctrl, Cmd or Alt — keep holding and press a key');
      return;
    }
    comboInput.value = [...mods, key].join('+');
    finish();
    announce(`Recorded combo ${comboInput.value}`);
  };
  document.addEventListener('keydown', onKey, true);
}

function macroTargetLabel(macro) {
  if (macro.action === 'open-profile') {
    const p = profiles.find((x) => x.id === macro.targetId);
    return p ? `${p.name} (${p.service})` : 'missing profile';
  }
  if (macro.action === 'copy-prompt') {
    const p = promptItems.find((x) => x.id === macro.targetId);
    return p ? p.title : 'missing prompt';
  }
  return '';
}

function renderMacros() {
  const list = $('macroList');
  if (!list) return;
  syncMacroTargetVisibility();
  list.innerHTML = '';
  if (!macroItems.length) {
    list.appendChild(el('p', 'note',
      'No macros yet. Add one above — for example ctrl+shift+m to open your favorite profile.'));
  }
  macroItems.forEach((macro) => {
    const card = el('div', 'card vault-item macro-item');
    const title = el('h3', '', macro.name);
    const target = macroTargetLabel(macro);
    const meta = el('div', 'svc',
      [macro.combo, MACRO_ACTION_LABELS[macro.action] || macro.action, target,
        macro.enabled ? '' : 'disabled',
        macro.useCount ? `used ${macro.useCount}×` : ''].filter(Boolean).join(' · '));
    const row = el('div', 'row');
    const enableBtn = makeButton(macro.enabled ? 'Disable' : 'Enable', 'small', async () => {
      macroItems = await api.macroSave({ ...macro, enabled: !macro.enabled });
      renderMacros();
    }, `${macro.enabled ? 'Disable' : 'Enable'} macro ${macro.name}`);
    enableBtn.setAttribute('aria-pressed', String(Boolean(macro.enabled)));
    row.append(
      makeButton('Run', 'primary small', () => runMacro(macro.id), `Run macro ${macro.name}`),
      enableBtn,
      makeButton(t('edit'), 'small', () => {
        editingMacroId = macro.id;
        $('macroFormTitle').textContent = `Edit “${macro.name}”`;
        $('macroSave').textContent = 'Save changes';
        $('macroName').value = macro.name;
        $('macroCombo').value = macro.combo;
        $('macroAction').value = macro.action;
        $('macroEnabled').checked = Boolean(macro.enabled);
        syncMacroTargetVisibility();
        if (macro.targetId) $('macroTarget').value = macro.targetId;
        $('macroName').focus();
        $('macroFormTitle').scrollIntoView({ block: 'start' });
      }),
      makeButton(t('delete'), 'danger small', async () => {
        if (!confirm(`Delete macro "${macro.name}" (${macro.combo})?`)) return;
        macroItems = await api.macroDelete(macro.id);
        if (editingMacroId === macro.id) clearMacroForm();
        renderMacros();
        announce(`Macro ${macro.name} deleted`);
      })
    );
    card.append(title, meta, row);
    list.appendChild(card);
  });
  // Mirror enabled macros into the shortcuts reference.
  const lines = $('macroShortcutLines');
  if (lines) {
    lines.innerHTML = '';
    macroItems.filter((m) => m.enabled).forEach((m) => {
      const target = macroTargetLabel(m);
      lines.appendChild(el('li', '',
        `${m.combo} — macro: ${m.name}${target ? ` (${target})` : ''}`));
    });
  }
}

async function runMacro(macroId) {
  const macro = macroItems.find((m) => m.id === macroId);
  if (!macro || !macro.enabled) return;
  try {
    macroItems = await api.macroUse(macro.id);
  } catch { /* counting is advisory; still run the action */ }
  renderMacros();
  refreshStats();
  switch (macro.action) {
    case 'open-profile': {
      const profile = profiles.find((p) => p.id === macro.targetId);
      if (!profile) {
        announce(`Macro "${macro.name}": target profile no longer exists`);
        await showHome();
        return;
      }
      cycle = null;
      await openProfile(profile.id);
      break;
    }
    case 'copy-prompt': {
      const item = promptItems.find((p) => p.id === macro.targetId);
      if (!item) {
        announce(`Macro "${macro.name}": target prompt no longer exists`);
        return;
      }
      await usePrompt(item);
      break;
    }
    case 'home': await showHome(); break;
    case 'vault': await showVault(); break;
    case 'prompts': await showPrompts(); break;
    case 'global-search': await openGlobalSearch(); break;
    case 'drawer': await setDrawer(!drawerOpen, !drawerOpen); break;
    case 'previous': await previousProfile(); break;
    case 'cycle': await cycleProfile(1); break;
    default: break;
  }
  announce(`Macro ${macro.name} (${macro.combo})`);
}

function buildGlobalSearchDialog() {
  const dialogEl = el('dialog');
  dialogEl.id = 'globalSearchDialog';
  dialogEl.setAttribute('aria-labelledby', 'globalSearchTitle');
  const title = i18nNode(el('h2'), 'globalSearch');
  title.id = 'globalSearchTitle';
  const note = el('p', 'note',
    'Searches profiles, Context Vault briefs, prompts and snippets — on this device only. ' +
    'Multiple words all must match; best matches first. ↑ ↓ move, Enter opens.');
  const input = el('input');
  input.id = 'globalSearchInput';
  input.type = 'search';
  input.placeholder = 'Type to search everything…';
  input.setAttribute('aria-label', 'Search profiles, vault, prompts and snippets');
  input.setAttribute('aria-controls', 'globalSearchResults');
  input.autocomplete = 'off';
  const recent = el('div');
  recent.id = 'recentSearches';
  const results = el('div');
  results.id = 'globalSearchResults';
  results.setAttribute('role', 'group');
  results.setAttribute('aria-label', 'Search results');
  const row = el('div', 'row dialog-row');
  const closeBtn = makeButton(t('close'), '', () => closeGlobalSearch());
  closeBtn.dataset.i18n = 'close';
  row.appendChild(closeBtn);
  dialogEl.append(title, note, input, recent, results, row);
  document.body.appendChild(dialogEl);

  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => runGlobalSearch(input.value), 160);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveGlobalSearchSelection(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      const target = globalSearchResults[globalSearchIndex] || globalSearchResults[0];
      if (target) activateGlobalSearchResult(target);
    }
  });
  // 'close' (not 'cancel'): sync after the dialog is actually closed, so
  // Esc returns the native profile view instead of leaving it hidden.
  dialogEl.addEventListener('close', () => { syncOverlay(); });
}

function buildShortcutsDialog() {
  const dialogEl = el('dialog');
  dialogEl.id = 'shortcutsDialog';
  dialogEl.setAttribute('aria-labelledby', 'shortcutsTitle');
  const title = i18nNode(el('h2'), 'keyboardShortcuts');
  title.id = 'shortcutsTitle';
  const list = el('ul', 'shortcut-list');
  [
    'Ctrl/Cmd+1–9 — switch profile', 'Ctrl+Tab / Ctrl+Shift+Tab — cycle recent',
    'Ctrl/Cmd+` — previous profile', 'Ctrl/Cmd+K — profile search',
    'Ctrl/Cmd+Shift+K — global search', 'Ctrl/Cmd+B — switch menu',
    'Ctrl/Cmd+Shift+V — vault', 'Ctrl/Cmd+Shift+P — prompts',
    'Ctrl/Cmd+Shift+H — home', 'Ctrl/Cmd+N — new profile', 'Esc — close',
  ].forEach((line) => list.appendChild(el('li', '', line)));
  const row = el('div', 'row dialog-row');
  const closeBtn = makeButton(t('close'), 'primary', async () => {
    dialogEl.close();
    await syncOverlay();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  });
  closeBtn.dataset.i18n = 'close';
  row.appendChild(closeBtn);
  dialogEl.append(title, list, row);
  document.body.appendChild(dialogEl);
}

function syncExtraSettingsUi() {
  const color = $('customAccentInput');
  if (color && settings.customAccent) color.value = settings.customAccent;
  const fontSelect = $('fontScaleSelect');
  if (fontSelect) fontSelect.value = String(settings.fontScale || 100);
  const reminder = $('reminderSelect');
  if (reminder) reminder.value = String(settings.sessionReminderDays ?? 90);
  const compactBtn = $('compactBtn');
  if (compactBtn) compactBtn.setAttribute('aria-pressed', String(Boolean(settings.compact)));
  const trayBtn = $('trayBtn');
  if (trayBtn) trayBtn.setAttribute('aria-pressed', String(Boolean(settings.minimizeToTray)));
  const launchBtn = $('launchUpdateBtn');
  if (launchBtn) launchBtn.setAttribute('aria-pressed', String(settings.checkUpdatesOnLaunch !== false));
  const vSort = $('vSort');
  if (vSort) vSort.value = settings.vaultSort || 'newest';
  const libSort = $('libSort');
  if (libSort) libSort.value = settings.librarySort || 'used';
  const libFavOnly = $('libFavOnly');
  if (libFavOnly) {
    libFavOnly.setAttribute('aria-pressed', String(Boolean(settings.libraryFavOnly)));
  }
  const languageSelect = $('languageSelect');
  if (languageSelect) languageSelect.value = settings.language === 'bn' ? 'bn' : 'en';
  const autoLaunchBtn = $('autoLaunchBtn');
  const autoLaunchStatus = $('autoLaunchStatus');
  if (autoLaunchBtn) {
    autoLaunchBtn.setAttribute('aria-pressed', String(Boolean(settings.autoLaunch)));
    const status = appInfoCache && appInfoCache.autoLaunch;
    // Disabled only when we know it cannot work here (Linux / dev run)
    // and it is currently off; the status line says why instead of
    // silently doing nothing. If it is somehow on, allow turning it off.
    autoLaunchBtn.disabled = Boolean(
      status && !status.supported && !settings.autoLaunch);
    if (autoLaunchStatus) {
      if (!status) {
        autoLaunchStatus.textContent = settings.autoLaunch
          ? 'On (checking OS login item…)' : 'Off by default.';
      } else if (!status.supported) {
        autoLaunchStatus.textContent = status.reason;
      } else if (status.inSync === false) {
        autoLaunchStatus.textContent =
          `Setting is ${status.desired ? 'on' : 'off'} but the OS login item is ` +
          `${status.actual ? 'on' : 'off'} (changed outside the app). Toggle to re-apply.`;
      } else {
        autoLaunchStatus.textContent = status.desired
          ? 'On — the app starts when you log in.'
          : 'Off by default — turn on to start the app when you log in.';
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Home extras rendering (health, stats, update banner)
// ---------------------------------------------------------------------------

async function refreshChecklist() {
  try {
    checklistCache = await api.getChecklist();
  } catch { /* checklist is advisory */ }
  extraHomeSignature = '';
  renderExtraHome();
}

async function reshowChecklist() {
  if (!settings.checklistDismissed) return;
  await updateSettings({ checklistDismissed: false });
  await refreshChecklist();
}

const CHECKLIST_UI = {
  profile: { label: 'Add or rename a profile for an account you own', go: 'Profiles',
    action: () => openDialog(null) },
  open: { label: 'Open a profile — log in on the official site only', go: 'Profiles',
    action: () => setDrawer(true, true) },
  vault: { label: 'Save a Context Vault brief to carry context between accounts',
    go: 'Vault', action: () => showVault() },
  prompt: { label: 'Save or copy a reusable prompt from the library', go: 'Library',
    action: () => showPrompts() },
  search: { label: 'Try global search (Ctrl+Shift+K) across everything', go: 'Search',
    action: () => openGlobalSearch() },
  backup: { label: 'Export a backup JSON (never contains passwords)',
    go: 'Backup',
    action: () => {
      const elx = $('backupTitle');
      if (elx) elx.scrollIntoView({ block: 'start' });
    } },
};

function renderChecklist() {
  const box = $('checklistSection');
  if (!box || !checklistCache) return;
  const { flags, progress } = checklistCache;
  if (settings.checklistDismissed || checklistCache.dismissed || progress.complete) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $('checklistNote').textContent =
    `${progress.done} of ${progress.total} done — pick up where you left off, ` +
    'on this device only.';
  const bar = $('checklistBar');
  bar.setAttribute('aria-valuenow', String(progress.pct));
  bar.firstChild.style.width = `${progress.pct}%`;
  const wrap = $('checklistSteps');
  wrap.innerHTML = '';
  for (const key of checklistCache.steps) {
    const ui = CHECKLIST_UI[key];
    if (!ui) continue;
    const done = flags[key] === true;
    const row = el('div', 'check-step' + (done ? ' done' : ''));
    row.append(
      el('span', 'check-box', done ? '✓' : ''),
      el('span', '', ui.label + (done ? ' — done' : '')));
    if (!done) {
      row.appendChild(makeButton(`${ui.go} →`, 'small', () => ui.action(), ui.label));
    }
    wrap.appendChild(row);
  }
}

async function refreshHealth() {
  try {
    healthList = await api.profileHealth();
    healthById = new Map(healthList.map((h) => [h.id, h]));
  } catch { /* health is advisory */ }
  renderExtraHome();
}

async function refreshStats() {
  try {
    statsCache = await api.getStats();
  } catch { /* stats are advisory */ }
  renderExtraHome();
}

async function refreshAppInfo() {
  try {
    appInfoCache = await api.getAppInfo();
    if (appInfoCache && appInfoCache.lastUpdateResult) {
      updateResultCache = appInfoCache.lastUpdateResult;
    }
  } catch { /* version line is advisory */ }
  syncExtraSettingsUi();
  renderExtraHome();
}

let extraHomeSignature = '';
function renderExtraHome() {
  // render() calls this on every keystroke/switch; rebuilding health +
  // stats DOM when nothing they show has changed is wasted work (and
  // would drop focus from their buttons).
  const signature = JSON.stringify([
    settings.language, settings.dismissedUpdateVersion, settings.lastUpdateCheckAt,
    profiles.map((p) => [p.id, p.name, p.service]),
    healthList, statsCache, checklistCache, settings.checklistDismissed,
    appInfoCache && appInfoCache.version,
    updateResultCache,
  ]);
  if (signature === extraHomeSignature) return;
  extraHomeSignature = signature;

  renderChecklist();
  const healthBody = $('healthBody');
  if (healthBody) {
    healthBody.innerHTML = '';
    if (!profiles.length) {
      healthBody.appendChild(el('p', 'note', 'No profiles yet.'));
    } else {
      const attention = healthList.filter((h) => h.needsAttention);
      if (!attention.length) {
        healthBody.appendChild(el('p', 'note ok-line',
          '✓ All profile sessions look fresh. Nothing needs attention.'));
      }
      attention.forEach((h) => {
        const profile = profiles.find((p) => p.id === h.id);
        if (!profile) return;
        const row = el('div', 'health-row');
        const text = el('div', 'health-text');
        text.append(
          el('b', '', `${profile.name} (${profile.service})`),
          el('span', 'note', ` — ${h.message}`)
        );
        const actions = el('div', 'row health-actions');
        actions.append(
          makeButton('Open to check', 'primary small', () => openProfile(profile.id)),
          makeButton(t('clearData'), 'small', () => clearProfile(profile))
        );
        row.append(text, actions);
        healthBody.appendChild(row);
      });
    }
  }

  const statsBody = $('statsBody');
  if (statsBody && statsCache) {
    statsBody.innerHTML = '';
    const gridEl = el('div', 'stats-grid');
    const card = (value, label) => {
      const c = el('div', 'stat-card');
      c.append(el('b', 'stat-value', String(value)), el('span', 'note', label));
      return c;
    };
    gridEl.append(
      card(statsCache.currentStreak || 0, t('statStreak')),
      card(statsCache.longestStreak || 0, t('statLongestStreak')),
      card(statsCache.activeDays || 0, t('statActiveDays')),
      card(statsCache.opensToday || 0, t('statOpensToday')),
      card(statsCache.totalOpens, t('statOpensTotal')),
      card(statsCache.opensLast7Days, t('statOpens7')),
      card(statsCache.opensPrev7Days || 0, t('statPrev7')),
      card(statsCache.opensLast30Days, t('statOpens30')),
      card(statsCache.bestDay ? statsCache.bestDay.opens : 0, t('statBestDay')),
      card(statsCache.avgOpensPerActiveDay || 0, t('statAvgDay')),
      card(`${statsCache.switchRate || 0}%`, t('statSwitchRate')),
      card(statsCache.profileCount, t('statProfiles')),
      card(statsCache.favoriteCount || 0, t('statFavorites')),
      card(statsCache.vaultCount, t('statVault')),
      card(`${statsCache.promptCount} + ${statsCache.snippetCount}`, t('statPrompts')),
      card(statsCache.promptUses, t('statPromptCopies')),
      card(statsCache.macroUses || 0, t('statMacroUses')),
      card(statsCache.searches, t('statSearches'))
    );
    statsBody.appendChild(gridEl);
    const bits = [];
    if (statsCache.totalOpens) {
      const delta = statsCache.opensDeltaPct || 0;
      bits.push(`Last 7 days: ${statsCache.opensLast7Days} opens ` +
        `(${delta >= 0 ? '+' : ''}${delta}% vs the 7 days before) · ` +
        `${statsCache.switchRate || 0}% of opens were switches` +
        (statsCache.bestDay && statsCache.bestDay.key
          ? ` · best day ${statsCache.bestDay.key} (${statsCache.bestDay.opens} opens)`
          : '') + '. Counts only, on this device.');
    }
    if (statsCache.currentStreak > 0) {
      bits.push(statsCache.activeToday
        ? `🔥 ${statsCache.currentStreak}-day streak — active today`
        : `🔥 ${statsCache.currentStreak}-day streak — open a profile today to keep it`);
    } else if (statsCache.lastActiveDay) {
      bits.push(`Last active day: ${statsCache.lastActiveDay}`);
    }
    if (statsCache.mostUsedProfile) {
      bits.push(`Most used: ${statsCache.mostUsedProfile.name} (${statsCache.mostUsedProfile.opens} opens)`);
    }
    const byService = Object.entries(statsCache.opensByService || {})
      .map(([service, count]) => `${service} ${count}`).join(' · ');
    if (byService) bits.push(`By service: ${byService}`);
    if (bits.length) statsBody.appendChild(el('p', 'note', bits.join('  ·  ')));
  }

  const versionLine = $('versionLine');
  if (versionLine && appInfoCache) {
    versionLine.textContent = `Installed version: ${appInfoCache.version}` +
      (settings.lastUpdateCheckAt
        ? ` · last checked ${new Date(settings.lastUpdateCheckAt).toLocaleString()}`
        : ' · not checked yet');
  }
  renderUpdateBanner();
}

function renderUpdateBanner() {
  const banner = $('updateBanner');
  if (!banner) return;
  const result = updateResultCache;
  const show = result && result.status === 'update-available' &&
    settings.dismissedUpdateVersion !== result.latestVersion;
  banner.hidden = !show;
  if (!show) return;
  banner.innerHTML = '';
  const text = el('span', '', `⬆ Version ${result.latestVersion} is available (you have ${result.currentVersion}). ` +
    'Nothing was downloaded — install it yourself from the release page when ready.');
  const actions = el('span', 'row banner-actions');
  actions.append(
    makeButton('Open release page', 'primary small', () => api.openUpdatePage()),
    makeButton('Dismiss', 'small', async () => {
      await updateSettings({ dismissedUpdateVersion: result.latestVersion });
      renderUpdateBanner();
    })
  );
  banner.append(text, actions);
}

async function checkUpdatesUi() {
  const status = $('updateStatus');
  const checkBtn = $('checkUpdatesBtn');
  if (status) status.textContent = 'Checking GitHub releases…';
  if (checkBtn) checkBtn.disabled = true;
  try {
    updateResultCache = await api.checkUpdates();
    settings = await api.getSettings();
  } catch (err) {
    updateResultCache = {
      status: 'offline',
      message: 'Could not check for updates (offline?). Nothing was downloaded.',
    };
  } finally {
    if (checkBtn) checkBtn.disabled = false;
  }
  if (status) status.textContent = updateResultCache.message || '';
  const openBtn = $('openReleaseBtn');
  if (openBtn) openBtn.hidden = updateResultCache.status !== 'update-available';
  applySettings();
  renderExtraHome();
  announce(updateResultCache.message || 'Update check finished');
}

// ---------------------------------------------------------------------------
// Prompt library
// ---------------------------------------------------------------------------

async function showPrompts() {
  mode = 'prompts';
  await setDrawer(false);
  render();
  renderPrompts();
  await syncOverlay();
}

function clearPromptForm() {
  editingPromptId = null;
  $('promptFormTitle').textContent = 'Add a prompt or snippet';
  $('promptSave').textContent = 'Save prompt';
  $('promptKind').value = 'prompt';
  $('promptTitle').value = '';
  $('promptCategory').value = '';
  $('promptTags').value = '';
  $('promptBody').value = '';
  $('promptPinned').checked = false;
  if ($('promptFavorite')) $('promptFavorite').checked = false;
}

async function savePromptFromForm() {
  const body = $('promptBody').value.trim();
  if (!body) {
    alert('Write the prompt/snippet text first.');
    $('promptBody').focus();
    return;
  }
  try {
    promptItems = await api.promptSave({
      id: editingPromptId || undefined,
      kind: $('promptKind').value,
      title: $('promptTitle').value.trim() || 'Untitled',
      category: $('promptCategory').value.trim(),
      tags: $('promptTags').value.split(',').map((t) => t.trim()).filter(Boolean),
      body,
      pinned: $('promptPinned').checked,
      favorite: $('promptFavorite') ? $('promptFavorite').checked : false,
    });
  } catch (err) {
    alert(`Could not save: ${err.message || err}`);
    return;
  }
  clearPromptForm();
  renderPrompts();
  renderMacros();
  refreshStats();
  refreshChecklist();
  announce('Prompt saved');
}

async function addStarterPrompts() {
  const existing = new Set(promptItems.map((p) => p.title.toLowerCase()));
  let added = 0;
  for (const starter of STARTER_PROMPTS) {
    if (existing.has(starter.title.toLowerCase())) continue;
    promptItems = await api.promptSave(starter);
    added += 1;
  }
  renderPrompts();
  refreshStats();
  announce(added ? `Added ${added} starter item(s)` : 'Starter pack already in your library');
  if (!added) alert('Starter pack is already in your library.');
}

/** Fill {{variable}} placeholders via a small dialog (Electron has no
 *  window.prompt). Resolves null if the user cancels. */
function fillPromptVariables(body) {
  const names = [...new Set([...String(body).matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map((m) => m[1].trim()))];
  if (!names.length) return Promise.resolve(String(body));
  return new Promise((resolve) => {
    const dialogEl = el('dialog');
    dialogEl.setAttribute('aria-labelledby', 'fillVarsTitle');
    const fillTitle = el('h2', '', 'Fill in the blanks');
    fillTitle.id = 'fillVarsTitle';
    dialogEl.appendChild(fillTitle);
    dialogEl.appendChild(el('p', 'note',
      'Last-used values are remembered on this device only — ' +
      'secret-looking values are never stored.'));
    const inputs = names.map((name, i) => {
      const label = el('label', '', name);
      label.htmlFor = `fillVar-${i}`;
      const input = el('input');
      input.id = `fillVar-${i}`;
      input.placeholder = name;
      input.autocomplete = 'off';
      input.value = (settings.promptVarMemory || {})[name] || '';
      dialogEl.append(label, input);
      return { name, input };
    });
    const row = el('div', 'row dialog-row');
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (dialogEl.open) dialogEl.close();
      dialogEl.remove();
      syncOverlay();
      resolve(value);
    };
    row.append(
      makeButton('Copy filled prompt', 'primary', () => {
        const answers = {};
        for (const { name, input } of inputs) {
          if (input.value) answers[name] = input.value.slice(0, 200);
        }
        if (Object.keys(answers).length) {
          updateSettings({
            promptVarMemory: { ...(settings.promptVarMemory || {}), ...answers },
          }).catch(() => { /* remembering is best-effort */ });
        }
        let filled = String(body);
        for (const { name, input } of inputs) {
          const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          filled = filled.replace(
            new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, 'g'), () => input.value);
        }
        finish(filled);
      }),
      makeButton('Cancel', '', () => finish(null))
    );
    dialogEl.appendChild(row);
    dialogEl.addEventListener('cancel', () => finish(null));
    document.body.appendChild(dialogEl);
    dialogEl.showModal();
    syncOverlay();
    inputs[0].input.focus();
  });
}

async function usePrompt(item) {
  const filled = await fillPromptVariables(item.body);
  if (filled === null) return;
  promptItems = await api.promptUse(item.id, filled);
  renderPrompts();
  refreshStats();
  refreshChecklist();
  announce(`Copied “${item.title}” — paste it into any profile`);
  alert('Copied. Open a profile and paste it as your message.');
}

function renderPrompts() {
  const list = $('promptList');
  if (!list) return;
  chipRow($('promptKindChips'),
    [['all', 'All'], ['prompt', 'Prompts'], ['snippet', 'Snippets']],
    promptKindFilter,
    (value) => { promptKindFilter = value; renderPrompts(); });
  const q = ($('promptSearch').value || '').trim();
  const items = librarySortItems(promptItems
    .filter((item) => promptKindFilter === 'all' || item.kind === promptKindFilter)
    .filter((item) => !settings.libraryFavOnly || item.favorite)
    .filter((item) => searchMatches(
      [item.title, item.category, item.body, ...(item.tags || [])].join(' '), q)),
  settings.librarySort || 'used');
  list.innerHTML = '';
  if (!items.length) {
    list.appendChild(el('p', 'note',
      promptItems.length ? 'Nothing matches your search/filter.' :
        'No prompts yet. Add one above, or tap “Add starter pack”.'));
    return;
  }
  items.forEach((item) => {
    const card = el('div', 'card vault-item prompt-item');
    const title = el('h3', '',
      `${item.favorite ? '★ ' : ''}${item.pinned ? '📌 ' : ''}${item.title}`);
    const meta = el('div', 'svc',
      [item.kind === 'snippet' ? 'Snippet' : 'Prompt', item.category,
        ...(item.tags || []).map((t) => `#${t}`),
        item.useCount ? `copied ${item.useCount}×` : '',
        item.lastUsedAt
          ? `last used ${new Date(item.lastUsedAt).toLocaleDateString()}` : '',
      ].filter(Boolean).join(' · '));
    const preview = el('p', 'note prompt-preview',
      item.body.length > 220 ? `${item.body.slice(0, 220)}…` : item.body);
    const row = el('div', 'row');
    row.append(
      makeButton('Copy', 'primary small', () => usePrompt(item), `Copy ${item.title}`),
      makeButton(item.pinned ? 'Unpin' : 'Pin', 'small', async () => {
        promptItems = await api.promptSave({ ...item, pinned: !item.pinned });
        renderPrompts();
      }),
      (() => {
        const favBtn = makeButton(
          item.favorite ? '★ Favorite' : '☆ Favorite', 'small', async () => {
            promptItems = await api.promptSave({ ...item, favorite: !item.favorite });
            renderPrompts();
            announce(item.favorite
              ? `Removed “${item.title}” from favorites`
              : `★ “${item.title}” pinned on top`);
          }, `${item.favorite ? 'Remove favorite' : 'Mark favorite'} ${item.title}`);
        favBtn.setAttribute('aria-pressed', String(Boolean(item.favorite)));
        return favBtn;
      })(),
      makeButton('Edit', 'small', () => {
        editingPromptId = item.id;
        $('promptFormTitle').textContent = `Edit “${item.title}”`;
        $('promptSave').textContent = 'Save changes';
        $('promptKind').value = item.kind;
        $('promptTitle').value = item.title;
        $('promptCategory').value = item.category || '';
        $('promptTags').value = (item.tags || []).join(', ');
        $('promptBody').value = item.body;
        $('promptPinned').checked = Boolean(item.pinned);
        if ($('promptFavorite')) $('promptFavorite').checked = Boolean(item.favorite);
        $('promptTitle').focus();
        $('promptFormTitle').scrollIntoView({ block: 'start' });
      }),
      makeButton('Duplicate', 'small', async () => {
        promptItems = await api.promptSave({
          kind: item.kind, title: `${item.title} (copy)`, category: item.category,
          tags: item.tags, body: item.body, pinned: false, favorite: false,
        });
        renderPrompts();
        refreshStats();
      }),
      makeButton('Delete', 'danger small', async () => {
        if (!confirm(`Delete “${item.title}” from this device?`)) return;
        promptItems = await api.promptDelete(item.id);
        if (editingPromptId === item.id) clearPromptForm();
        renderPrompts();
        macroItems = await api.macrosLoad();
        renderMacros();
        refreshStats();
      })
    );
    card.append(title, meta, preview, row);
    list.appendChild(card);
  });
}

async function exportVaultMarkdown() {
  const markdown = await api.vaultExportMarkdown();
  downloadText(`context-vault-${new Date().toISOString().slice(0, 10)}.md`, markdown, 'text/markdown');
  announce('Vault exported as Markdown');
}

async function exportPromptsMarkdown() {
  const markdown = await api.promptsExportMarkdown();
  downloadText(`prompt-library-${new Date().toISOString().slice(0, 10)}.md`, markdown, 'text/markdown');
  announce('Prompt library exported as Markdown');
}

// ---------------------------------------------------------------------------
// Vault version history (last 20 per brief, this device only) + prompt packs
// ---------------------------------------------------------------------------

/** Simple line diff (LCS), capped like the web build: 600 lines per side. */
function vaultDiffLines(oldText, newText) {
  const a = String(oldText).split('\n').slice(0, 600);
  const b = String(newText).split('\n').slice(0, 600);
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push(`  ${a[i]}`); i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push(`- ${a[i]}`); i += 1; }
    else { out.push(`+ ${b[j]}`); j += 1; }
  }
  while (i < a.length) { out.push(`- ${a[i]}`); i += 1; }
  while (j < b.length) { out.push(`+ ${b[j]}`); j += 1; }
  return out;
}

function openVaultHistory(id) {
  const item = vaultItems.find((x) => x.id === id);
  if (!item) return;
  const versions = Array.isArray(item.versions) && item.versions.length
    ? item.versions : [{ at: item.at, brief: item.brief, from: item.from || '' }];
  const dialogEl = el('dialog');
  dialogEl.id = 'vaultHistoryDialog';
  dialogEl.setAttribute('aria-labelledby', 'vaultHistoryTitle');
  dialogEl.setAttribute('aria-describedby', 'vaultHistoryMeta');
  const title = el('h2', '', `${t('versionHistory')} — ${item.title}`);
  title.id = 'vaultHistoryTitle';
  const meta = el('p', 'note',
    `${versions.length} version(s), newest first, stored only on this device (last 20 kept).`);
  meta.id = 'vaultHistoryMeta';
  const diff = el('pre', 'vault-diff', 'Pick “Diff vs latest” on a version above.');
  diff.setAttribute('aria-label', 'Line differences from the latest version');
  diff.tabIndex = 0;
  const list = el('div');
  [...versions].map((v, idx) => ({ v, idx })).reverse().forEach(({ v, idx }) => {
    const row = el('div', 'vault-history-row');
    const left = el('span');
    left.append(
      el('b', '', `v${idx + 1}${idx === versions.length - 1 ? ' (latest)' : ''}`),
      el('small', '', ` ${new Date(v.at).toLocaleString()} · ` +
        `${v.brief.length.toLocaleString()} characters`));
    const btns = el('span', 'row');
    const mk = (label, fn) => {
      const b = makeButton(label, 'small', fn,
        `${label} for version ${idx + 1} of ${item.title}`);
      btns.appendChild(b);
    };
    mk('View', () => {
      $('vBrief').value = v.brief;
      $('vFrom').value = v.from || item.from || '';
      editingVaultId = item.id;
      updateVaultEditState();
      dialogEl.close();
      $('vBrief').focus();
    });
    mk('Diff vs latest', () => {
      const latest = versions[versions.length - 1];
      if (idx === versions.length - 1) {
        diff.textContent = 'That is the latest version — nothing to diff.';
        return;
      }
      const lines = vaultDiffLines(v.brief, latest.brief);
      diff.textContent = lines.some((l) => l[0] !== ' ')
        ? lines.join('\n') : 'No line differences from the latest version.';
      announce(`Diff for version ${idx + 1} shown`);
    });
    if (idx !== versions.length - 1) {
      mk('Restore', async () => {
        const now = Date.now();
        item.versions = [...versions,
          { at: now, brief: v.brief, from: v.from || item.from || '' }].slice(-20);
        item.brief = v.brief;
        item.from = v.from || item.from || '';
        item.at = now;
        vaultItems = [item, ...vaultItems.filter((x) => x.id !== item.id)];
        await persistVault();
        editingVaultId = item.id;
        $('vBrief').value = v.brief;
        updateVaultEditState();
        dialogEl.close();
        announce(`Restored version ${idx + 1} as the new latest version`);
        alert(`Restored v${idx + 1} as the new latest version (history kept).`);
      });
    }
    row.append(left, btns);
    list.appendChild(row);
  });
  const closeRow = el('div', 'row dialog-row');
  const closeBtn = makeButton(t('close'), 'primary', () => dialogEl.close());
  closeBtn.dataset.i18n = 'close';
  closeRow.appendChild(closeBtn);
  dialogEl.append(title, meta, list, diff, closeRow);
  dialogEl.addEventListener('close', () => { dialogEl.remove(); syncOverlay(); });
  document.body.appendChild(dialogEl);
  dialogEl.showModal();
  syncOverlay();
  closeBtn.focus();
}

async function exportPromptPack() {
  if (!promptItems.length) {
    alert('Library is empty — nothing to pack yet.');
    return;
  }
  const pack = await api.promptsExportPack();
  downloadJson('prompt-pack.json', pack);
  $('packStatus').textContent =
    `Exported ${pack.items.length} item(s). Anyone with the file can read them — ` +
    'never put a password in a prompt.';
  announce(`Prompt pack exported (${pack.items.length} items)`);
}

async function importPromptPackFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    alert('That pack is over 2 MB — not imported.');
    return;
  }
  try {
    const data = JSON.parse(await file.text());
    const result = await api.promptsImportPack(data);
    promptItems = result.prompts;
    renderPrompts();
    refreshStats();
    const message = `Imported ${result.added} new item(s); ` +
      `${result.duplicates} duplicate(s) skipped` +
      (result.skipped ? `; ${result.skipped} invalid/secret-shaped skipped` : '') + '.';
    $('packStatus').textContent = message;
    announce(`Prompt pack imported: ${result.added} new`);
    alert(message);
  } catch (err) {
    alert(`That file is not a valid prompt pack JSON. ${err.message || ''}`.trim());
  }
}

// ---------------------------------------------------------------------------
// Global search
// ---------------------------------------------------------------------------

async function openGlobalSearch() {
  lastFocus = document.activeElement;
  await setDrawer(false);
  const dialogEl = $('globalSearchDialog');
  if (!dialogEl.open) dialogEl.showModal();
  await syncOverlay();
  const input = $('globalSearchInput');
  input.focus();
  input.select();
  if (input.value.trim()) runGlobalSearch(input.value);
  else {
    renderRecentSearches();
    renderGlobalSearchResults('Type to search profiles, vault briefs, prompts and snippets.');
  }
}

async function closeGlobalSearch() {
  const dialogEl = $('globalSearchDialog');
  if (dialogEl.open) dialogEl.close();
  await syncOverlay();
  if (lastFocus && lastFocus.focus && mode !== 'profile') lastFocus.focus();
}

function renderRecentSearches() {
  const box = $('recentSearches');
  if (!box) return;
  box.innerHTML = '';
  const recent = settings.recentSearches || [];
  if (!recent.length) return;
  const row = el('div', 'recent-searches');
  row.appendChild(el('span', 'note', `${t('recentSearches')}:`));
  recent.forEach((query) => {
    const chip = makeButton(query, 'chip small', () => {
      const input = $('globalSearchInput');
      input.value = query;
      runGlobalSearch(query);
      input.focus();
    }, `Search again for ${query}`);
    row.appendChild(chip);
  });
  row.appendChild(makeButton(t('clearHistory'), 'small', async () => {
    settings.recentSearches = await api.clearRecentSearches();
    renderRecentSearches();
    announce('Recent search history cleared');
  }, 'Clear recent search history on this device'));
  box.appendChild(row);
}

async function runGlobalSearch(query) {
  if (!String(query || '').trim()) {
    globalSearchResults = [];
    renderRecentSearches();
    renderGlobalSearchResults('Type to search profiles, vault briefs, prompts and snippets.');
    return;
  }
  const recentBox = $('recentSearches');
  if (recentBox) recentBox.innerHTML = '';
  const result = await api.globalSearch(query);
  if (Array.isArray(result.recentSearches)) {
    settings.recentSearches = result.recentSearches;
  }
  globalSearchResults = result.results || [];
  globalSearchIndex = globalSearchResults.length ? 0 : -1;
  renderGlobalSearchResults(globalSearchResults.length ? '' : 'No matches on this device.');
  refreshStats();
}

function renderGlobalSearchResults(message) {
  const box = $('globalSearchResults');
  box.innerHTML = '';
  if (message) {
    box.appendChild(el('p', 'note', message));
    return;
  }
  globalSearchResults.forEach((result, i) => {
    const b = el('button', 'search-result' + (i === globalSearchIndex ? ' selected' : ''));
    b.type = 'button';
    if (i === globalSearchIndex) b.setAttribute('aria-current', 'true');
    const kind = el('span', 'search-kind', result.type);
    const main = el('span', 'search-main');
    main.append(el('b', '', result.title));
    if (result.subtitle) main.appendChild(el('small', '', result.subtitle));
    if (result.snippet) main.appendChild(el('small', 'search-snippet', result.snippet));
    b.append(kind, main);
    b.addEventListener('click', () => activateGlobalSearchResult(result));
    b.addEventListener('mouseenter', () => {
      globalSearchIndex = i;
      renderGlobalSearchResults('');
    });
    box.appendChild(b);
  });
}

function moveGlobalSearchSelection(direction) {
  if (!globalSearchResults.length) return;
  globalSearchIndex =
    (globalSearchIndex + direction + globalSearchResults.length) % globalSearchResults.length;
  renderGlobalSearchResults('');
  const selected = $('globalSearchResults').querySelector('.search-result.selected');
  if (selected) selected.scrollIntoView({ block: 'nearest' });
}

async function activateGlobalSearchResult(result) {
  const query = ($('globalSearchInput').value || '').trim();
  if (query) {
    try {
      settings.recentSearches = await api.rememberSearch(query);
    } catch { /* remembering is best-effort; main refuses secret-shaped */ }
    refreshChecklist();
  }
  await closeGlobalSearch();
  if (result.type === 'profile') {
    await openProfile(result.id);
  } else if (result.type === 'vault') {
    await showVault();
    const item = vaultItems.find((x) => x.id === result.id) ||
      vaultItems[result.index];
    if (item) {
      $('vBrief').value = item.brief;
      $('vFrom').value = item.from || '';
      announce(`Opened vault brief “${item.title || 'Brief'}”`);
    }
  } else {
    await showPrompts();
    $('promptSearch').value = result.title;
    renderPrompts();
    announce(`Found “${result.title}” in the prompt library — tap Copy to use it`);
  }
}

// ---------------------------------------------------------------------------
// Menu / tray actions + extra wiring
// ---------------------------------------------------------------------------

async function handleMenuAction(action) {
  if (!action || typeof action.type !== 'string') return;
  if (action.type === 'update-available') {
    updateResultCache = action.result;
    settings = await api.getSettings();
    renderExtraHome();
    return;
  }
  const searchDialog = $('globalSearchDialog');
  if (searchDialog && searchDialog.open && action.type !== 'global-search') {
    await closeGlobalSearch();
  }
  switch (action.type) {
    case 'open-profile':
      cycle = null;
      await openProfile(action.id);
      break;
    case 'home': await showHome(); break;
    case 'vault': await showVault(); break;
    case 'prompts': await showPrompts(); break;
    case 'global-search': await openGlobalSearch(); break;
    case 'new-profile': await openDialog(null); break;
    case 'drawer': await setDrawer(!drawerOpen); break;
    case 'search': await setDrawer(true, true); break;
    case 'export-vault-markdown': await exportVaultMarkdown(); break;
    case 'check-updates':
      await showHome();
      await checkUpdatesUi();
      break;
    case 'shortcuts-help': {
      const dialogEl = $('shortcutsDialog');
      if (!dialogEl.open) dialogEl.showModal();
      await syncOverlay();
      break;
    }
    default: break;
  }
}

function wireExtra() {
  let promptSearchTimer = null;
  $('promptSearch').addEventListener('input', () => {
    clearTimeout(promptSearchTimer);
    promptSearchTimer = setTimeout(renderPrompts, 90);
  });
  api.onMenuAction((action) => { handleMenuAction(action); });
  document.addEventListener('keydown', async (e) => {
    const target = e.target;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' || target.isContentEditable);
    if (e.key === '?' && !typing && !dialog.open && !tourDialog.open) {
      lastFocus = document.activeElement;
      const dialogEl = $('shortcutsDialog');
      if (!dialogEl.open) dialogEl.showModal();
      await syncOverlay();
    }
  });
  const shortcutsDialog = $('shortcutsDialog');
  shortcutsDialog.addEventListener('close', () => { syncOverlay(); });
}


init();

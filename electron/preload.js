'use strict';

// Minimal bridge for the local shell UI only. Profile web pages never receive
// this preload, so official sites cannot reach any of these functions.
// No function here accepts a URL or a password — by design. Backup import
// passes parsed JSON to main, which re-validates and allowlist-copies it.
// Update checks are read-only in main; the renderer cannot supply a
// download URL or trigger an install.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('multiAiSwitcher', {
  listProfiles: () => ipcRenderer.invoke('mas:list-profiles'),
  addProfile: (name, service, meta) =>
    ipcRenderer.invoke('mas:add-profile', { name, service, ...(meta || {}) }),
  editProfile: (id, name, service, meta) =>
    ipcRenderer.invoke('mas:edit-profile', { id, name, service, ...(meta || {}) }),
  deleteProfile: (id) => ipcRenderer.invoke('mas:delete-profile', id),
  clearProfile: (id) => ipcRenderer.invoke('mas:clear-profile', id),
  openProfile: (id) => ipcRenderer.invoke('mas:open-profile', id),
  showHome: () => ipcRenderer.invoke('mas:show-home'),
  setOverlay: (open) => ipcRenderer.invoke('mas:set-overlay', Boolean(open)),
  vaultLoad: () => ipcRenderer.invoke('mas:vault-load'),
  vaultSave: (items) => ipcRenderer.invoke('mas:vault-save', items),
  vaultExportMarkdown: () => ipcRenderer.invoke('mas:vault-export-markdown'),
  copyText: (text) => ipcRenderer.invoke('mas:copy-text', String(text || '')),
  getSettings: () => ipcRenderer.invoke('mas:get-settings'),
  setSettings: (partial) => ipcRenderer.invoke('mas:set-settings', partial || {}),
  exportBackup: () => ipcRenderer.invoke('mas:export-backup'),
  importBackup: (data, replace) =>
    ipcRenderer.invoke('mas:import-backup', { data, replace: Boolean(replace) }),
  // Prompt library + snippets
  promptsLoad: () => ipcRenderer.invoke('mas:prompts-load'),
  promptSave: (item) => ipcRenderer.invoke('mas:prompt-save', item || {}),
  promptDelete: (id) => ipcRenderer.invoke('mas:prompt-delete', id),
  promptUse: (id, text) => ipcRenderer.invoke('mas:prompt-use', { id, text: String(text || '') }),
  promptsExportMarkdown: () => ipcRenderer.invoke('mas:prompts-export-markdown'),
  promptsExportPack: () => ipcRenderer.invoke('mas:prompts-export-pack'),
  promptsImportPack: (data) => ipcRenderer.invoke('mas:prompts-import-pack', data),
  // Keyboard macros (app actions / copy a prompt; never type into a page)
  macrosLoad: () => ipcRenderer.invoke('mas:macros-load'),
  macroSave: (item) => ipcRenderer.invoke('mas:macro-save', item || {}),
  macroDelete: (id) => ipcRenderer.invoke('mas:macro-delete', id),
  macroUse: (id) => ipcRenderer.invoke('mas:macro-use', id),
  setMacroRecording: (recording) =>
    ipcRenderer.invoke('mas:set-macro-recording', Boolean(recording)),
  // Global search / profile health / local stats
  globalSearch: (query) => ipcRenderer.invoke('mas:global-search', String(query || '')),
  // Recent searches are remembered in main only on an acted-on query;
  // secret-shaped queries are refused there. Checklist + stats CSV too.
  rememberSearch: (query) => ipcRenderer.invoke('mas:remember-search', String(query || '')),
  clearRecentSearches: () => ipcRenderer.invoke('mas:clear-recent-searches'),
  getChecklist: () => ipcRenderer.invoke('mas:get-checklist'),
  statsCsv: () => ipcRenderer.invoke('mas:stats-csv'),
  profileHealth: () => ipcRenderer.invoke('mas:profile-health'),
  getStats: () => ipcRenderer.invoke('mas:get-stats'),
  resetStats: () => ipcRenderer.invoke('mas:reset-stats'),
  // App info + update check (check/notify only)
  getAppInfo: () => ipcRenderer.invoke('mas:get-app-info'),
  checkUpdates: () => ipcRenderer.invoke('mas:check-updates'),
  openUpdatePage: () => ipcRenderer.invoke('mas:open-update-page'),
  onShortcut: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('mas:shortcut', listener);
    return () => ipcRenderer.removeListener('mas:shortcut', listener);
  },
  onMenuAction: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('mas:menu-action', listener);
    return () => ipcRenderer.removeListener('mas:menu-action', listener);
  },
});

import { storageGet, storageSet } from '../core/storage.js';

export function initTheme(store, forcedTheme = null, onThemeApplied = null) {
  const saved = forcedTheme || storageGet('theme', 'light');
  const mode = saved === 'dark' ? 'dark' : 'light';
  applyTheme(mode, store, onThemeApplied);
}

export function applyTheme(mode, store, onThemeApplied = null) {
  const next = mode === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  storageSet('theme', next);
  store.setState({ theme: next });
  if (typeof onThemeApplied === 'function') onThemeApplied(next);
}

export function toggleTheme(store, onThemeApplied = null) {
  const current = store.getState().theme;
  applyTheme(current === 'dark' ? 'light' : 'dark', store, onThemeApplied);
}

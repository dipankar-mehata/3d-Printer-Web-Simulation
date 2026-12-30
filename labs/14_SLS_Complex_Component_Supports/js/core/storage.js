const PREFIX = 'vlab3d:';

export function storageGet(key, fallback = null) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : raw;
  } catch {
    return fallback;
  }
}

export function storageSet(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, String(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function storageGetJson(key, fallback = null) {
  const raw = storageGet(key, null);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function storageSetJson(key, value) {
  try {
    storageSet(key, JSON.stringify(value));
  } catch {
    // Ignore serialization errors
  }
}

export { parseJsonOrUndef as parsePreferenceJson } from '@jini-ai/core/contracts/storage';

export function readPreference(key: string, fallback: string) {
  try { return sessionStorage.getItem('sanaa.' + key) ?? fallback; }
  catch { return fallback; }
}
export function savePreference(key: string, value: string) {
  try { sessionStorage.setItem('sanaa.' + key, value); }
  catch { /* The UI continues to work with storage disabled. */ }
}

/** Kept across restarts: how replies are shown, and when Activity was last looked at. */
type LastingKey = 'display' | 'seen';
export function readDockPreference(key: LastingKey, fallback: string) {
  const old = readPreference('dock.' + key, fallback);
  try { return localStorage.getItem('sanaa.dock.' + key) ?? old; }
  catch { return old; }
}

export function saveDockPreference(key: LastingKey, value: string) {
  savePreference('dock.' + key, value);
  try { localStorage.setItem('sanaa.dock.' + key, value); }
  catch { /* The session preference still applies. */ }
}

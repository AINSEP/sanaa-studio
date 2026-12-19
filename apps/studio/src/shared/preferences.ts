export { parseJsonOrUndef as parsePreferenceJson } from '@jini-ai/core/contracts/storage';

export function readPreference(key: string, fallback: string) {
  try { return sessionStorage.getItem('sanaa.' + key) ?? fallback; }
  catch { return fallback; }
}
export function savePreference(key: string, value: string) {
  try { sessionStorage.setItem('sanaa.' + key, value); }
  catch { /* The UI continues to work with storage disabled. */ }
}

export function readDockPreference(key: 'open' | 'width' | 'display', fallback: string) {
  const old = readPreference('dock.' + key, fallback);
  try { return localStorage.getItem('sanaa.dock.' + key) ?? old; }
  catch { return old; }
}

export function saveDockPreference(key: 'open' | 'width' | 'display', value: string) {
  savePreference('dock.' + key, value);
  try { localStorage.setItem('sanaa.dock.' + key, value); }
  catch { /* The session preference still applies. */ }
}

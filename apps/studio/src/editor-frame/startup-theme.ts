import { useEffect, useState } from 'react';
import type { ColorScheme, EditorStartupTheme } from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import { frameReports } from './reports.js';
import { watchWorn, worn } from './theme.js';

const schemes = frameReports<ColorScheme>();
export const useEditorScheme = schemes.useReport;

type Source = { moduleId: string; url: string; load: NonNullable<EditorDocuments['startupTheme']> };

/** The settings belong to the editor. A new Studio tab can read them, but only the first open instance may prime them. */
function beforeOpen(moduleId: string, start: (canWrite: boolean) => void) {
  const locks = navigator.locks;
  if (!locks) { start(false); return; }
  let release!: () => void;
  const closed = new Promise<void>(resolve => { release = resolve; });
  const name = lease(moduleId);
  void locks.request(name + '.opening', async () => {
    const first = await locks.request(name, { ifAvailable: true }, lock => !!lock);
    // Queue our lease before the next opener can check for open instances.
    void locks.request(name, { mode: 'shared' }, () => closed);
    start(first);
  }).catch(() => start(false));
  return release;
}

const themeStamp = (moduleId: string) => 'sanaa.editor-scheme.' + moduleId;

/** The settings to start with. A shade the owner picked that is already light or dark enough stays as it is. */
export function startingSettings(theme: EditorStartupTheme, raw: string | null, scheme: ColorScheme) {
  return theme.read(raw) === scheme ? raw : theme.update(raw, scheme);
}

/** Save the settings to start with, and give them; nothing while older settings still wait for the editor to move them. */
function prime(theme: EditorStartupTheme, raw: string | null, scheme: ColorScheme) {
  if (raw === null && theme.legacyKey && localStorage.getItem(theme.legacyKey)) return undefined;
  const next = startingSettings(theme, raw, scheme);
  if (next && next !== raw) localStorage.setItem(theme.key, next);
  return next;
}

const lease = (moduleId: string) => 'sanaa.editor-settings.' + moduleId;
const holders = async (moduleId: string) => ((await navigator.locks.query()).held ?? []).filter(lock => lock.name === lease(moduleId)).length;

/** Why a new frame of this editor would not start in Studio's mode, if it would not. */
export async function settingsBlock(moduleId: string) {
  if (!navigator.locks) return 'no-settings' as const;
  return await holders(moduleId) > 1 ? 'other-tab' as const : undefined;
}

/** For a reload, once the old frame is gone: the next one starts in Studio's mode, whatever the editor saved. */
export async function forgetStartedScheme(moduleId: string) {
  // The old frame's lease goes a moment after it does, and the next one must be first to write the settings.
  for (let attempt = 0; attempt < 100 && await holders(moduleId) > 0; attempt += 1) await new Promise(resolve => setTimeout(resolve, 50));
  localStorage.removeItem(themeStamp(moduleId));
}

/** Add what Studio needs the editor to start with, whether or not its mode changes. */
function prepare(theme: EditorStartupTheme, raw: string | null) {
  if (!theme.prepare || (raw === null && theme.legacyKey && localStorage.getItem(theme.legacyKey))) return raw;
  const next = theme.prepare(raw);
  if (next !== null && next !== raw) localStorage.setItem(theme.key, next);
  return next;
}

function startTheme(moduleId: string, theme: EditorStartupTheme, canWrite: boolean) {
  const started = chooseScheme(moduleId, theme, canWrite);
  return canWrite ? prepare(theme, started) : started;
}

function chooseScheme(moduleId: string, theme: EditorStartupTheme, canWrite: boolean) {
  const stamp = themeStamp(moduleId);
  const raw = localStorage.getItem(theme.key);
  const scheme = worn();
  if (!canWrite || (raw !== null && localStorage.getItem(stamp) === scheme)) return raw;
  const next = prime(theme, raw, scheme);
  if (next === undefined) return raw;
  localStorage.setItem(stamp, scheme);
  return next;
}

/**
 * Resolve the navigation URL before the iframe exists. Opening another view never navigates a mounted iframe. A new
 * `generation` resolves it again, for a new iframe.
 */
export function useEditorSource({ moduleId, generation = 0 }: { moduleId: string; generation?: number }, url: string | undefined,
  load: EditorDocuments['startupTheme']) {
  const [ready, setReady] = useState<{ url: string; from: string; generation: number }>();
  useEffect(() => {
    if (!url || !load) return;
    return openWithTheme({ moduleId, url, load }, next => setReady({ url: next, from: url, generation }));
  }, [moduleId, url, load, generation]);
  if (!load) return url;
  return ready && ready.from === url && ready.generation === generation ? ready.url : undefined;
}

function openWithTheme({ moduleId, url, load }: Source, ready: (url: string) => void) {
  let current = true;
  let release: (() => void) | undefined;
  let clear: (() => void) | undefined;
  let listen: ((event: StorageEvent) => void) | undefined;
  const stop = forgetOnSchemeChange(themeStamp(moduleId));
  void load().then(theme => {
    if (!current) return;
    release = beforeOpen(moduleId, canWrite => {
      if (!current) return;
      // Storage events carry the writing page's URL. Give each frame its own so another tab's changes cannot recolour this one.
      const address = new URL(url, location.href);
      address.searchParams.set('studio-frame', crypto.randomUUID());
      const report = (raw: string | null) => {
        const scheme = theme.read(raw);
        if (scheme) clear = schemes.publish(moduleId, scheme);
        else { clear?.(); clear = undefined; }
      };
      try { report(startTheme(moduleId, theme, canWrite)); }
      catch { report(null); }
      listen = event => {
        if (event.key !== theme.key || event.url !== address.href) return;
        try { report(event.newValue); } catch { /* Keep the last known scheme. */ }
      };
      window.addEventListener('storage', listen);
      ready(address.href);
    });
  }, () => { if (current) ready(url); });
  return () => {
    current = false;
    stop();
    if (listen) window.removeEventListener('storage', listen);
    clear?.();
    release?.();
  };
}

/** A change and a change back still supersede the earlier editor preference at its next start. */
function forgetOnSchemeChange(stamp: string) {
  let previous = worn();
  return watchWorn(() => {
    const scheme = worn();
    if (scheme === previous) return;
    previous = scheme;
    try { localStorage.removeItem(stamp); } catch { /* Storage may be blocked. */ }
  });
}

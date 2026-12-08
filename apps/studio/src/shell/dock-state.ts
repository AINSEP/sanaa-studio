import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { readDockPreference, saveDockPreference } from '../shared/preferences.js';

export const dockMin = 288;
export const dockMax = 680;
const dockDefault = 344;
export function dockWidth(value: number, viewport: number) {
  return Math.max(dockMin, Math.min(maxWidth(viewport), Number.isFinite(value) ? Math.round(value) : dockDefault));
}
function maxWidth(viewport: number) {
  return Math.max(dockMin, Math.min(dockMax, Math.floor(viewport * .55)));
}

export function dockWantsEscape({ key, defaultPrevented, claimed }: { key: string; defaultPrevented: boolean; claimed: boolean }) {
  return key === 'Escape' && !defaultPrevented && !claimed;
}

function overlayOpen() {
  const selector = 'dialog[open], [role="dialog"], [role="menu"], [role="listbox"], [aria-haspopup][aria-expanded="true"], .jini-conv-rename';
  return Array.from(document.querySelectorAll(selector)).some(element => element.getClientRects().length > 0);
}
export function useDockEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    let claimed = false;
    // Snapshot before a menu's key handler removes it. Close only in the bubble phase.
    const capture = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') claimed = event.repeat || overlayOpen(); };
    const bubble = (event: globalThis.KeyboardEvent) => {
      if (dockWantsEscape({ key: event.key, defaultPrevented: event.defaultPrevented, claimed })) {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', capture, true);
    window.addEventListener('keydown', bubble);
    return () => { window.removeEventListener('keydown', capture, true); window.removeEventListener('keydown', bubble); };
  }, [open, close]);
}

export function useDockWidth() {
  const [preferred, setWidth] = useState(() => Number(readDockPreference('width', String(dockDefault))));
  const [viewport, setViewport] = useState(() => innerWidth);
  const width = dockWidth(preferred, viewport);
  useEffect(() => {
    const resize = () => setViewport(innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const drag = useRef<{ id: number; x: number; width: number } | null>(null);
  const update = (value: number) => {
    const next = dockWidth(value, innerWidth);
    setWidth(next);
    saveDockPreference('width', String(next));
  };
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, width };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (state?.id === event.pointerId) update(state.width + state.x - event.clientX);
  }
  function finish() { drag.current = null; }
  function keyResize(event: KeyboardEvent<HTMLDivElement>) {
    const sizes: Record<string, number> = { ArrowLeft: width + 24, ArrowRight: width - 24, Home: dockMin, End: dockMax };
    const next = sizes[event.key];
    if (next === undefined) return;
    event.preventDefault();
    update(next);
  }
  return { width, max: maxWidth(viewport), start, move, finish, keyResize };
}

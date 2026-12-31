import { createContext, useCallback, useContext, useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@jini-ai/ui';
import { savePreference } from '../shared/preferences.js';
import { effectiveSide, initialColumn, sideKey, type Column, type Side } from './column-state.js';
import type { MenuItem, PageMenus } from './menus.js';

export type { MenuItem } from './menus.js';

type State = Column & {
  heading: HTMLElement | null;
  controls: HTMLElement | null;
  /** How many mounted, active pages have controls. */
  panels: number;
  noControls: boolean;
  /** How many of those are editor pages, which keep their own side. */
  editors: number;
  /** How many times someone put the open chat away. */
  chatExits: number;
  menus: Readonly<Record<string, PageMenus>>;
  tabs: Readonly<Record<string, readonly MenuItem[]>>;
};
export type SlotStore = ReturnType<typeof createSlotStore>;

export function createSlotStore() {
  let state: State = { ...initialColumn(), heading: null, controls: null, panels: 0, noControls: false, editors: 0, chatExits: 0, menus: {}, tabs: {} };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(change: (current: State) => Partial<State>) {
      const next = change(state);
      if (Object.entries(next).every(([key, value]) => state[key as keyof State] === value)) return;
      state = { ...state, ...next };
      for (const listener of listeners) listener();
    },
  };
}

const Slots = createContext<SlotStore | null>(null);
/** Workspace pages stay mounted while hidden; an inactive page registers nothing. */
export const PageActive = createContext(true);
/** Set around the heading's tab list, so the View menu can list those tabs. */
const HeadingTabs = createContext(false);

export function PageSlotsProvider({ children, store }: { children: ReactNode; store?: SlotStore }) {
  const [own] = useState(() => store ?? createSlotStore());
  return <Slots.Provider value={own}>{children}</Slots.Provider>;
}

const nothing = () => () => undefined;
function useSlot<T>(select: (state: State) => T, none: T): T {
  const store = useContext(Slots);
  const read = () => store ? select(store.get()) : none;
  return useSyncExternalStore(store?.subscribe ?? nothing, read, read);
}

function useOutlet(key: 'heading' | 'controls') {
  const store = useContext(Slots);
  return useCallback((node: HTMLElement | null) => store?.set(() => ({ [key]: node })), [store, key]);
}
export function HeadingOutlet() {
  return <div className="studio-heading-row" ref={useOutlet('heading')}/>;
}
export function ControlsOutlet() {
  return <div className="studio-controls-body" ref={useOutlet('controls')}/>;
}

/** A page heading: in the heading row under a shell, inline without one. */
export function HeadingSlot({ children }: { children: ReactNode }) {
  const store = useContext(Slots);
  const active = useContext(PageActive);
  const node = useSlot(state => state.heading, null);
  if (!store) return <>{children}</>;
  return node && createPortal(<div className="studio-heading-slot" hidden={!active}>{children}</div>, node);
}
export function HeadingTabList({ children }: { children: ReactNode }) {
  return <HeadingTabs.Provider value>{children}</HeadingTabs.Provider>;
}

/** Makes the Controls side of the right-hand column available while mounted and active. */
export function useControlsPresence(present: boolean, editor = false) {
  const store = useContext(Slots);
  const active = useContext(PageActive);
  useEffect(() => {
    if (!store || !active || !present) return;
    const count = (by: number) => store.set(state => ({ panels: state.panels + by, editors: state.editors + (editor ? by : 0) }));
    count(1);
    return () => count(-1);
  }, [store, active, present, editor]);
}

/** An active page can resolve without a Controls panel. */
export function useNoControls(confirmed: boolean) {
  const store = useContext(Slots);
  const active = useContext(PageActive);
  useEffect(() => {
    if (!store || !active || !confirmed) return;
    store.set(() => ({ noControls: true }));
    return () => store.set(() => ({ noControls: false }));
  }, [store, active, confirmed]);
}

export function PageControls({ label, children }: { label: string; children: ReactNode }) {
  const t = useT();
  const store = useContext(Slots);
  const active = useContext(PageActive);
  const node = useSlot(state => state.controls, null);
  useControlsPresence(true);
  const panel = <aside className="page-controls" aria-label={t(label)} hidden={!active}>{children}</aside>;
  if (!store) return panel;
  return node && createPortal(panel, node);
}

/** Holds one registration in the store for as long as it is active and unchanged. */
function useRegistration<K extends 'menus' | 'tabs'>(key: K, { enabled, signature, value }: { enabled: boolean; signature: string; value(): State[K][string] }) {
  const store = useContext(Slots);
  const active = useContext(PageActive);
  const id = useId() + signature;
  const readValue = useEffectEvent(value);
  useEffect(() => {
    if (!store || !active || !enabled) return;
    const entry = readValue();
    store.set(state => ({ [key]: { ...state[key], [id]: entry } }));
    return () => store.set(state => {
      const { [id]: _gone, ...rest } = state[key];
      return { [key]: rest };
    });
  }, [store, active, enabled, key, id]);
}

const describe = (items: readonly MenuItem[] = []) => items.map(({ id, label, disabled, checked }) => [id, label, !!disabled, checked]);
/** The same items, each running whatever the caller's newest list says, so fresh arrays never re-register. */
function latestRun(items: readonly MenuItem[], latest: () => readonly MenuItem[] | undefined) {
  return items.map(item => ({ ...item, run: () => latest()?.find(entry => entry.id === item.id)?.run() }));
}

export function usePageMenu(menus: PageMenus) {
  const latest = useRef(menus);
  latest.current = menus;
  useRegistration('menus', {
    enabled: true, signature: JSON.stringify([describe(menus.file), describe(menus.edit)]),
    value: () => ({
      file: latestRun(latest.current.file ?? [], () => latest.current.file),
      edit: latestRun(latest.current.edit ?? [], () => latest.current.edit),
    }),
  });
}

/** Called by the tab list: only the one in the heading reports itself to the View menu. */
export function useHeadingTabs(tabs: readonly MenuItem[]) {
  const latest = useRef(tabs);
  latest.current = tabs;
  useRegistration('tabs', {
    enabled: useContext(HeadingTabs), signature: JSON.stringify(describe(tabs)),
    value: () => latestRun(latest.current, () => latest.current),
  });
}

export function usePageMenus() {
  const menus = useSlot(state => state.menus, undefined);
  const tabs = useSlot(state => state.tabs, undefined);
  const all = Object.values(menus ?? {});
  return {
    menus: { file: all.flatMap(entry => entry.file ?? []), edit: all.flatMap(entry => entry.edit ?? []) },
    tabs: Object.values(tabs ?? {}).flat(),
  };
}

/** Capture the reply at the close action, before another one can start during rendering. */
export function useChatExit(onExit: () => void) {
  const store = useContext(Slots);
  const notify = useEffectEvent(onExit);
  useEffect(() => {
    if (!store) return;
    let seen = store.get().chatExits;
    return store.subscribe(() => {
      const exits = store.get().chatExits;
      if (seen === exits) return;
      seen = exits;
      notify();
    });
  }, [store]);
}

export function useRightColumn(editor?: boolean) {
  const store = useContext(Slots);
  const saved = useSlot(state => state[sideKey(editor ?? state.editors > 0)], 'ai' as Side);
  const open = useSlot(state => state.open, false);
  const hasControls = useSlot(state => state.panels > 0, false);
  const noControls = useSlot(state => state.noControls, false);
  const show = useCallback((side: Side) => {
    // Read when pressed: a chat request can arrive in the same commit that changes the page.
    const key = sideKey(editor ?? !!store?.get().editors);
    savePreference('column.' + key, side);
    store?.set(() => ({ [key]: side, open: true }));
  }, [store, editor]);
  const chatExits = useSlot(state => state.chatExits, 0);
  const close = useCallback((chatShown = false) => store?.set(state => ({
    open: false, chatExits: state.chatExits + Number(state.open && chatShown),
  })), [store]);
  /** Put the column away because the window became narrow, which is not someone leaving the chat. */
  const fold = useCallback(() => store?.set(() => ({ open: false })), [store]);
  return { side: effectiveSide(saved, hasControls), saved, hasControls, noControls, open, chatExits, show, close, fold };
}

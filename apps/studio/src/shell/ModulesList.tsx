import { useT } from '@jini-ai/ui';
import { menuFocusIndex } from '@jini-ai/ui/browser';
import type { ModuleListing } from '@sanaa/contracts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { megabytes, useModules } from '../pages/ModulesPage.js';
import { CatalogFeedback } from '../modules/CatalogFeedback.js';
import { createModuleMenuFocus } from '../modules/menu-focus.js';
import type { CatalogStatus } from '../modules/catalog.js';
import type { Session } from '../shared/hooks.js';
import { followLink } from './follow-link.js';
import { NavIcon } from './nav-icons.js';

const listId = 'studio-modules-menu';
const openDelay = 120;
/** Long enough for the pointer to travel from the icon to the list. */
const leaveDelay = 250;

export type InstalledPage = { path: string; label: string; current: boolean };
type ListProps = {
  session: Pick<Session, 'api' | 'invoke'>; changed(): void; installed: readonly InstalledPage[]; useModulesHook?: typeof useModules;
};

/** Where a list key moves focus, `'close'` when the list should close, or undefined for keys it leaves alone. */
export function listKey(key: string, index: number, count: number): 'close' | number | undefined {
  if (key === 'Escape' || key === 'Tab' || key === 'ArrowLeft') return 'close';
  return menuFocusIndex({ key, current: index, count }) ?? undefined;
}

/**
 * The Modules entry of the navigation bar. Its list opens beside the bar on hover, focus or click: installed module
 * pages open in one click, and the rest of the catalog leads to that module's row on the Modules page.
 */
export function ModulesList({ go, current, ...props }: ListProps & { go(address: string): void; current?: boolean }) {
  const t = useT();
  const popup = useRef<HTMLDivElement>(null);
  const { open, show, later, close, trigger, quiet } = useFlyout();
  const { enter, catalogStatus, cancelFocus } = useListEntry(popup);
  const top = useBesideTop(open, trigger, popup);
  const openAndEnter = () => { show(); enter(); };
  const visit = (event: MouseEvent<HTMLAnchorElement>, address: string, id?: string) => followLink(event, () => {
    close(false);
    go(address);
    // Already on the Modules page at this row, so nothing else will move focus there.
    if (id) document.getElementById(id)?.focus();
  });
  return <div className="studio-modules-anchor" onPointerEnter={event => { if (event.pointerType !== 'touch') later(true, openDelay); }}
    onPointerLeave={event => { if (event.pointerType !== 'touch') later(false, leaveDelay); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(false); }}>
    <button ref={trigger} type="button" className="studio-nav-item jini-tooltip" data-agent-element="nav-modules" data-tooltip={t('Modules')}
      data-tooltip-placement="right" aria-label={t('Modules')} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-current={current ? 'page' : undefined} onFocus={() => { if (!quiet.current) show(); }} onClick={show}
      onKeyDown={event => triggerKey(event, { open, enter: openAndEnter, close })}>
      <NavIcon path="/modules"/>
    </button>
    {open && <div ref={popup} id={listId} className="studio-modules-popover" style={{ top, left: trigger.current?.getBoundingClientRect().right }}
      // Keeps focus where it is when the pointer presses on a heading or a gap.
      onMouseDown={event => event.preventDefault()} onFocus={cancelFocus} onKeyDown={event => popupKey(event, close)}>
      <div className="studio-modules-list" role="menu" aria-label={t('Modules')}>
        <ModulesListPanel {...props} visit={visit} onCatalogStatus={catalogStatus}/>
      </div>
    </div>}
  </div>;
}

function triggerKey(event: KeyboardEvent, { open, enter, close }: { open: boolean; enter(): void; close(restore: boolean): void }) {
  if (['ArrowRight', 'ArrowDown', 'Enter', ' '].includes(event.key)) {
    event.preventDefault();
    enter();
  } else if (event.key === 'Tab') close(false);
  else if (event.key === 'Escape' && open) {
    event.preventDefault();
    close(true);
  }
}

function popupKey(event: KeyboardEvent<HTMLDivElement>, close: (restore: boolean) => void) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (event.key === ' ' && index >= 0) {
    event.preventDefault();
    items[index]!.click();
    return;
  }
  const next = listKey(event.key, index, items.length);
  if (next === undefined) return;
  // Tab carries on from the Modules entry, so focus goes back there first and the browser moves it along.
  if (next === 'close') {
    if (event.key !== 'Tab') event.preventDefault();
    close(true);
    return;
  }
  event.preventDefault();
  items[next]?.focus();
}

function useFlyout() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Set while focus is handed back, so that does not open the list again. */
  const quiet = useRef(false);
  const later = useCallback((value: boolean, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(value), delay);
  }, []);
  const show = useCallback(() => { clearTimeout(timer.current); setOpen(true); }, []);
  const close = useCallback((restore: boolean) => {
    clearTimeout(timer.current);
    setOpen(false);
    if (!restore) return;
    quiet.current = true;
    trigger.current?.focus();
    quiet.current = false;
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  useDismiss(open, close);
  return { open, show, later, close, trigger, quiet };
}

/** A list opened by hover has no focus inside it, so Escape and outside presses are heard on the document. */
function useDismiss(open: boolean, close: (restore: boolean) => void) {
  useEffect(() => {
    if (!open) return;
    const inside = (node: EventTarget | null) => (node as Element | null)?.closest?.('.studio-modules-anchor');
    const down = (event: PointerEvent) => { if (!inside(event.target)) close(false); };
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || inside(event.target)) return;
      event.preventDefault();
      close(false);
    };
    const away = () => close(false);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    window.addEventListener('blur', away);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('blur', away);
    };
  }, [open, close]);
}

/** Moves focus into the list for a keyboard user, waiting for the catalog when there is nothing to focus yet. */
function useListEntry(popup: RefObject<HTMLDivElement | null>) {
  const [pending, setPending] = useState<ReturnType<typeof createModuleMenuFocus>>();
  const rows = (modulesOnly: boolean) =>
    popup.current?.querySelectorAll<HTMLElement>(modulesOnly ? '.studio-modules-entry' : '[role="menuitem"]') ?? [];
  const enter = () => {
    const first = rows(true)[0];
    if (first) first.focus();
    else setPending(createModuleMenuFocus({ last: false, origin: document.activeElement, entries: rows }));
  };
  const catalogStatus = useCallback((status: CatalogStatus) => { pending?.settle(status, document.activeElement); }, [pending]);
  return { enter, catalogStatus, cancelFocus: pending?.cancel };
}

/** Level with the entry, moved up as far as needed to stay inside the window. */
function useBesideTop(open: boolean, anchor: RefObject<HTMLElement | null>, popup: RefObject<HTMLElement | null>) {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const trigger = anchor.current;
    const list = popup.current;
    if (!open || !trigger || !list) return;
    const place = () => {
      const lowest = innerHeight - list.offsetHeight - 8;
      setTop(Math.max(8, Math.min(trigger.getBoundingClientRect().top, lowest)));
    };
    place();
    // The catalog arrives after the flyout opens, so its original height is only provisional.
    const observer = new ResizeObserver(place);
    observer.observe(list);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open, anchor, popup]);
  return top;
}

type PanelProps = ListProps & {
  visit(event: MouseEvent<HTMLAnchorElement>, address: string, id?: string): void; onCatalogStatus?(status: CatalogStatus): void;
};

/** The list body. It mounts only while the list is open, so the catalog is fetched when the owner looks. */
export function ModulesListPanel({ session, changed, installed, visit, onCatalogStatus, useModulesHook = useModules }: PanelProps) {
  const t = useT();
  const { items, status, retry } = useModulesHook(session, changed);
  useEffect(() => { onCatalogStatus?.(installed.length ? 'ready' : status); }, [onCatalogStatus, status, installed.length]);
  const missing = items?.filter(item => !item.installed) ?? [];
  return <>
    {installed.length > 0 && <div role="group" aria-label={t('Installed')}>
      <p className="studio-modules-group" aria-hidden="true">{t('Installed')}</p>
      {installed.map(page => <a key={page.path} role="menuitem" tabIndex={-1} href={page.path} className="studio-modules-entry"
        aria-current={page.current ? 'page' : undefined} onClick={event => visit(event, page.path)}>
        <span className="studio-modules-label">{t(page.label)}</span>
      </a>)}
    </div>}
    <CatalogFeedback status={status} retry={retry} menu/>
    {status === 'ready' && items?.length === 0 && <p className="studio-modules-note" role="none">{t('No modules are available')}</p>}
    {missing.length > 0 && <div role="group" aria-label={t('Not installed')}>
      <p className="studio-modules-group" aria-hidden="true">{t('Not installed')}</p>
      {missing.map(item => <CatalogEntry key={item.id} item={item} visit={visit}/>)}
    </div>}
    <a role="menuitem" tabIndex={-1} href="/modules" className="studio-modules-manage" onClick={event => visit(event, '/modules')}>{t('Manage modules…')}</a>
  </>;
}

function CatalogEntry({ item, visit }: { item: ModuleListing; visit: PanelProps['visit'] }) {
  const t = useT();
  const address = '/modules#' + item.id;
  return <a role="menuitem" tabIndex={-1} href={address} className="studio-modules-entry" data-agent-element={'modules-entry-' + item.id}
    onClick={event => visit(event, address, item.id)}>
    <span className="studio-modules-label">{t(item.label)}</span>
    {item.engine?.sizeBytes !== undefined && <span className="studio-modules-size">{megabytes(item.engine.sizeBytes)}</span>}
  </a>;
}

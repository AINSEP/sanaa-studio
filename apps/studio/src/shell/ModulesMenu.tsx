import { RemixIcon, useT } from '@jini-ai/ui';
import type { ModuleListing } from '@sanaa/contracts';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { megabytes, useModules } from '../pages/ModulesPage.js';
import type { Session } from '../shared/hooks.js';

const menuId = 'studio-modules-menu';
type Translate = ReturnType<typeof useT>;
type ModuleState = 'added' | 'engine-missing' | 'not-added';

/**
 * The row a menu key moves focus to, `'close'` when the menu should close, or undefined for keys the menu leaves alone.
 * `index` is -1 when focus is still on the trigger. Arrow keys wrap, Home and End jump, Escape and Tab dismiss.
 */
export function menuKey(key: string, index: number, count: number): 'close' | number | undefined {
  if (key === 'Escape' || key === 'Tab') return 'close';
  if (count === 0) return undefined;
  if (key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowUp') return index <= 0 ? count - 1 : index - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

/**
 * The Modules rail icon as a menu button: its popover lists the catalog with each module's state and download size,
 * and every row opens the Modules page at that module. Add and Remove stay on the page, which the footer opens.
 */
export function ModulesMenu({ session, changed, go, current, useModulesHook = useModules }: {
  session: Pick<Session, 'api' | 'invoke'>; changed(): void; go(next: string): void; current?: boolean; useModulesHook?: typeof useModules;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  const close = useCallback((restore: boolean) => {
    setOpen(false);
    setPosition(undefined);
    if (restore) trigger.current?.focus();
  }, []);
  const place = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) setPosition({ top: rect.top, left: rect.right + 8, maxHeight: Math.max(160, innerHeight - rect.top - 8) });
  }, []);
  const openMenu = (last: boolean) => {
    focusLast.current = last;
    place();
    setOpen(true);
  };
  useOutsideClose(open, trigger, popover, () => close(true));
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const items = popover.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    if (!items?.length) return;
    (focusLast.current ? items[items.length - 1] : items[0])?.focus();
    focusLast.current = false;
  }, [open]);
  const triggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape' && open) { event.preventDefault(); close(true); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    openMenu(event.key === 'ArrowUp');
  };
  const visit = (event: MouseEvent<HTMLAnchorElement>, id?: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(false);
    setPosition(undefined);
    go('/modules');
    if (id) location.hash = id;
  };
  return <div className="studio-modules-menu">
    <button ref={trigger} type="button" className="studio-modules-trigger" data-agent-element="nav-modules"
      aria-label={t('Modules')} title={t('Modules')} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      aria-current={current ? 'page' : undefined}
      onClick={() => { if (open) close(true); else openMenu(false); }} onKeyDown={triggerKey}>
      <RemixIcon name="apps-2-add-line" size={19}/>
    </button>
    {open && <div ref={popover} id={menuId} role="menu" aria-label={t('Modules')} className="studio-modules-popover"
      style={position && { top: position.top, left: position.left, maxHeight: position.maxHeight }} onKeyDown={event => menuKeys(event, popover.current, close)}>
      <ModulesMenuPanel session={session} changed={changed} visit={visit} useModulesHook={useModulesHook}/>
    </div>}
  </div>;
}

function useOutsideClose(open: boolean, trigger: { current: HTMLButtonElement | null }, popover: { current: HTMLDivElement | null }, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (event: PointerEvent) => {
      const target = event.target as Node;
      if (trigger.current?.contains(target) || popover.current?.contains(target)) return;
      close();
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open, trigger, popover, close]);
}

function menuKeys(event: KeyboardEvent<HTMLDivElement>, root: HTMLDivElement | null, close: (restore: boolean) => void) {
  const items = [...(root?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (event.key === ' ') {
    if (index < 0) return;
    event.preventDefault();
    items[index]?.click();
    return;
  }
  const next = menuKey(event.key, index, items.length);
  if (next === 'close') {
    if (event.key === 'Escape') event.preventDefault();
    close(event.key === 'Escape');
    return;
  }
  if (next === undefined) return;
  event.preventDefault();
  items[next]?.focus();
}

/** The popover body. It mounts only while the menu is open, so the catalog is fetched when the owner first looks. */
export function ModulesMenuPanel({ session, changed, visit, useModulesHook = useModules }: {
  session: Pick<Session, 'api' | 'invoke'>; changed(): void;
  visit(event: MouseEvent<HTMLAnchorElement>, id?: string): void; useModulesHook?: typeof useModules;
}) {
  const t = useT();
  const { items } = useModulesHook(session, changed);
  return <>
    {items === undefined && <p className="studio-modules-note" role="none">{t('Loading modules…')}</p>}
    {items?.length === 0 && <p className="studio-modules-note" role="none">{t('No modules are available')}</p>}
    {items?.map(item => <ModuleEntry key={item.id} item={item} visit={visit}/>)}
    <a role="menuitem" tabIndex={-1} href="/modules" className="studio-modules-manage" onClick={event => visit(event)}>{t('Manage modules')}</a>
  </>;
}

function ModuleEntry({ item, visit }: { item: ModuleListing; visit(event: MouseEvent<HTMLAnchorElement>, id?: string): void }) {
  const t = useT();
  const state = moduleState(item);
  return <a role="menuitem" tabIndex={-1} href={'/modules#' + item.id} className="studio-modules-entry" data-state={state}
    data-agent-element={'modules-entry-' + item.id} onClick={event => visit(event, item.id)}>
    <span className="studio-modules-label">{t(item.label)}</span>
    <span className="studio-modules-state">{stateLabel(t, state)}</span>
    {item.engine?.sizeBytes !== undefined && <span className="studio-modules-size">{megabytes(item.engine.sizeBytes)}</span>}
  </a>;
}

function moduleState(item: ModuleListing): ModuleState {
  if (item.engine?.state === 'missing') return 'engine-missing';
  return item.installed ? 'added' : 'not-added';
}

function stateLabel(t: Translate, state: ModuleState) {
  if (state === 'added') return t('Added');
  if (state === 'engine-missing') return t('Engine missing');
  return t('Not added');
}

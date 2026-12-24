import { RemixIcon, useT } from '@jini-ai/ui';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import type { CraftEditorPage } from '@sanaa/contracts';
import { formatShortcut } from '../command-palette/PaletteDialog.js';
import { globalShortcuts } from '../command-palette/shortcuts.js';
import { MenuButton, type MenuRowState } from './MenuButton.js';
import {
  editorLibraryMenu, fitItems, mainMenus, menubarKey, modulesMenu, moreMenu, studioLibraryMenu,
  type LibraryMenu, type Menu, type MenuContext, type SideButtonId,
} from './menus.js';

export type MenuRowProps = {
  context: MenuContext;
  /** The editor on the current page, if that page is one, with its name. */
  editor?: { site: CraftEditorPage; title: string; library?: LibraryMenu };
  /** The column side whose button is filled. */
  active: 'ai' | 'controls' | undefined;
  press(side: 'ai' | 'controls'): void;
};

/** The navigation bar's width, which a row over an editor's own menus never crosses. */
const navWidth = 40;

export function MenuRow({ context, editor, active, press }: MenuRowProps) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const over = overEditor(editor);
  const ids: SideButtonId[] = ['find', 'modules', 'library', ...context.hasControls ? ['controls' as const] : [], 'ai'];
  const dropped = useFit(ref, { count: ids.length, end: over?.end, editor: !!editor });
  const row = useOpenMenu(ref);
  const library = editor ? editorLibraryMenu(context, editor.library) : studioLibraryMenu(context);
  const more: Menu = { id: 'more', label: t('More'), items: moreMenu(context, { hidden: ids.slice(0, dropped), editor: !!editor, library }) };
  const popups = { modules: { id: 'modules', label: t('Modules'), items: modulesMenu(context) }, library: { id: 'library', label: t('Library'), items: library } };
  return <header ref={ref} className="studio-menu-row" data-over={over ? true : undefined} style={over?.style}>
    <RowStart context={context} editor={editor} row={row}/>
    <div className="studio-menu-end">
      {ids.map((id, index) => <div key={id} data-fit={id} className={index < dropped ? 'studio-menu-dropped' : undefined}>
        {id === 'modules' || id === 'library'
          ? <MenuButton menu={popups[id]} row={row}>{popups[id].label} ▾</MenuButton>
          : <SideButton id={id} context={context} active={active} press={press}/>}
      </div>)}
      {(editor || dropped > 0) && <div data-fit="more"><MenuButton menu={more} row={row} tooltip={more.label}>⋯</MenuButton></div>}
    </div>
  </header>;
}

/** How a row over an editor's own menu row is painted, and where those menus end. */
function overEditor(editor: MenuRowProps['editor']) {
  const menu = editor?.site.menuRow;
  if (!menu) return undefined;
  const end = menu.end * (editor.site.zoom ?? 1);
  return { end, style: { '--studio-menu-color': menu.color, height: menu.height, '--studio-menu-end': end + 'px' } as CSSProperties };
}

/** Studio's menus on its own pages; an editor without a menu row to share gets its name. */
function RowStart({ context, editor, row }: Pick<MenuRowProps, 'context' | 'editor'> & { row: MenuRowState }) {
  if (!editor) return <StudioMenus context={context} row={row}/>;
  return editor.site.menuRow ? null : <span className="studio-menu-title">{editor.title}</span>;
}

function SideButton({ id, context, active, press }: { id: 'find' | 'controls' | 'ai' } & Pick<MenuRowProps, 'context' | 'active' | 'press'>) {
  const t = useT();
  if (id !== 'find') {
    return <button type="button" className="studio-menu-button studio-side-button" data-agent-element={'column-' + id}
      aria-pressed={active === id} onClick={() => press(id)}>{t(id === 'ai' ? 'AI' : 'Controls')}</button>;
  }
  const label = t('Find tools and commands') + ' (' + formatShortcut(globalShortcuts[0], t) + ')';
  return <button type="button" className="studio-menu-button studio-menu-icon" data-palette-trigger aria-label={label} title={label}
    aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K" onClick={context.find}>
    <RemixIcon name="search-line" size={15}/>
  </button>;
}

/** Back, Forward and the menu bar, which Studio's own pages have. */
function StudioMenus({ context, row }: { context: MenuContext; row: MenuRowState }) {
  const t = useT();
  const [current, setCurrent] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const menus = mainMenus(context);
  const at = (index: number) => {
    setCurrent(index);
    bar.current?.querySelectorAll<HTMLElement>('[role="menuitem"][aria-haspopup]')[index]?.focus();
  };
  const step = (from: string, by: 1 | -1) => {
    const index = menus.findIndex(menu => menu.id === from);
    if (index < 0) return;
    const next = (index + by + menus.length) % menus.length;
    at(next);
    row.setOpen(menus[next]!.id);
  };
  const barKey = (event: KeyboardEvent) => {
    const next = menubarKey(event.key, current, menus.length);
    if (typeof next !== 'number' || (event.target as Element).closest('[role="menu"]')) return;
    event.preventDefault();
    at(next);
    if (row.open) row.setOpen(menus[next]!.id);
  };
  return <div className="studio-menu-start">
    <HistoryButton label={t('Back')} icon="arrow-left-line" run={context.back} enabled={context.canBack}/>
    <HistoryButton label={t('Forward')} icon="arrow-right-line" run={context.forward} enabled={context.canForward}/>
    <div ref={bar} className="studio-menubar" role="menubar" aria-label={t('Application menu')} onKeyDown={barKey}>
      {menus.map((menu, index) => <MenuButton key={menu.id} menu={menu} row={{ ...row, step }} inBar tabIndex={index === current ? 0 : -1}/>)}
    </div>
  </div>;
}

/** No `title`: its tooltip would cover the two arrows. */
function HistoryButton({ label, icon, run, enabled }: { label: string; icon: 'arrow-left-line' | 'arrow-right-line'; run(): void; enabled: boolean }) {
  return <button type="button" className="studio-menu-button studio-menu-icon" aria-label={label} onClick={run} disabled={!enabled}>
    <RemixIcon name={icon} size={15}/>
  </button>;
}

/** One open menu at a time; a press elsewhere, or the window losing focus (to an editor's frame), closes it. */
export function useOpenMenu(row: RefObject<HTMLElement | null>): MenuRowState {
  const [open, setOpen] = useState<string>();
  useEffect(() => {
    if (!open) return;
    const down = (event: PointerEvent) => { if (!row.current?.contains(event.target as Node)) setOpen(undefined); };
    const away = () => setOpen(undefined);
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('blur', away);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('blur', away);
    };
  }, [open, row]);
  return { open, setOpen };
}

type Fit = { count: number; end: number | undefined; editor: boolean };

/** How many right-hand buttons do not fit and go into More. Dropped ones stay laid out, unseen, to be measured. */
function useFit(ref: RefObject<HTMLElement | null>, fit: Fit) {
  const [dropped, setDropped] = useState(0);
  const latest = useRef(fit);
  latest.current = fit;
  const measure = useRef(() => {
    const row = ref.current;
    if (row) setDropped(measureRow(row, latest.current));
  });
  useLayoutEffect(() => measure.current());
  useEffect(() => {
    const observer = new ResizeObserver(() => measure.current());
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement);
    return () => observer.disconnect();
  }, [ref]);
  return Math.min(dropped, fit.count - 1);
}

function measureRow(row: HTMLElement, { end, editor }: Fit) {
  const width = (selector: string) => row.querySelector<HTMLElement>(selector)?.offsetWidth ?? 0;
  const items = [...row.querySelectorAll<HTMLElement>('.studio-menu-end > [data-fit]:not([data-fit="more"])')];
  const more = width('[data-fit="more"]') || 32;
  const room = end === undefined
    ? row.clientWidth - width('.studio-menu-start') - width('.studio-menu-title') - 16
    : (row.parentElement?.clientWidth ?? 0) - navWidth - end - 8;
  // Editor pages always carry More, so its space is taken before anything is fitted.
  return fitItems(room - (editor ? more : 0), items.map(item => item.offsetWidth), editor ? 0 : more);
}

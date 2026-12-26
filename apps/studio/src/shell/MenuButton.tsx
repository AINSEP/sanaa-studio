import { useMenuKeyboard, type DocumentFocus } from '@jini-ai/ui/browser';
import type { KeyboardEvent, ReactNode } from 'react';
import type { Menu, MenuEntry, MenuItem } from './menus.js';

/** Which menu of the row is open; opening another by hover or arrow swaps it. */
export type MenuRowState = { open: string | undefined; setOpen(id: string | undefined): void; step?(from: string, by: 1 | -1): void };

const noDocument = { activeElement: null, body: null } as unknown as DocumentFocus;

/** In-editor actions hand back the keyboard. Dialogs can use the trigger as their return point. */
export function focusAfterMenuAction(item: Pick<MenuItem, 'focusEditor'>, trigger: HTMLButtonElement | null) {
  if (!trigger) return;
  const frame = item.focusEditor && trigger.ownerDocument.querySelector<HTMLIFrameElement>(
    '.studio-editor[data-active="true"] .studio-editor-frame');
  (frame || trigger).focus();
}

export function MenuButton({ menu, row, className = 'studio-menu-button', children, tooltip, inBar, tabIndex }: {
  menu: Menu; row: MenuRowState; className?: string; children?: ReactNode; tooltip?: string; inBar?: boolean; tabIndex?: number;
}) {
  const open = row.open === menu.id;
  const { menuRef, triggerRef, onMenuKeyDown } = useMenuKeyboard({ open }, { doc: typeof document === 'undefined' ? noDocument : document });
  const triggerKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    row.setOpen(menu.id);
  };
  const leave = () => { triggerRef.current?.focus(); row.setOpen(undefined); };
  const popupKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      return leave();
    }
    const sideways = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : undefined;
    if (!sideways || !row.step) return onMenuKeyDown(event);
    event.preventDefault();
    row.step(menu.id, sideways);
  };
  const choose = (item: MenuItem) => {
    if (item.disabled) return;
    focusAfterMenuAction(item, triggerRef.current);
    row.setOpen(undefined);
    // Run once the menu has gone, so whatever opens next can remember its focus target.
    setTimeout(item.run);
  };
  return <div className="studio-menu" data-menu={menu.id}>
    <button ref={triggerRef} type="button" className={className} role={inBar ? 'menuitem' : undefined} tabIndex={tabIndex}
      aria-haspopup="menu" aria-expanded={open} aria-label={tooltip} title={tooltip}
      onClick={() => row.setOpen(open ? undefined : menu.id)} onPointerEnter={() => { if (row.open && !open) row.setOpen(menu.id); }}
      onKeyDown={triggerKey}>{children ?? menu.label}</button>
    {open && <div ref={menuRef} className="studio-menu-popup" role="menu" aria-label={menu.label} onKeyDown={popupKey}>
      <MenuEntries items={menu.items} choose={choose}/>
    </div>}
  </div>;
}

function MenuLabel({ item: { label, detail } }: { item: MenuItem }) {
  if (!detail) return label;
  return <><span className="studio-menu-label">{label}</span>{' '}<span className="studio-menu-detail">{detail}</span></>;
}

export function MenuEntries({ items, choose }: { items: readonly MenuEntry[]; choose(item: MenuItem): void }) {
  return <>{items.map(entry => {
    if ('separator' in entry) return <div key={entry.id} role="separator" className="studio-menu-separator"/>;
    if ('heading' in entry) return <div key={entry.id} role="presentation" className="studio-menu-heading">{entry.heading}</div>;
    // `aria-disabled` rather than `disabled`: a disabled button cannot take focus and would stop the arrows.
    return <button key={entry.id} type="button" className="studio-menu-item" tabIndex={-1}
      role={entry.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={entry.checked}
      aria-disabled={entry.disabled || undefined} onClick={() => choose(entry)}><MenuLabel item={entry}/></button>;
  })}</>;
}

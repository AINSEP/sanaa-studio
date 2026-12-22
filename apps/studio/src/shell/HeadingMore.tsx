import { useT } from '@jini-ai/ui';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { MenuButton } from './MenuButton.js';
import { useOpenMenu } from './MenuRow.js';
import type { MenuItem } from './menus.js';

/** `counterpart` names the inline control the item stands for; without it, the item's own `id`. */
export type HeadingMoreItem = MenuItem & { counterpart?: string };

/**
 * The heading's "⋯" menu. Put it inside `PageHeader`'s `actions` and mark each inline control that may give way with
 * `data-heading-item="<id or counterpart>"`. While the heading is too narrow, those controls are hidden one by one, in
 * the order their items are listed, and the menu shows the items of the hidden ones only. Several items may share one
 * counterpart (a group of presets). Anything that should shrink first (selects, search) just needs to be shrinkable.
 */
export function HeadingMore({ items }: { items: readonly HeadingMoreItem[] }) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const row = useOpenMenu(host);
  const dropped = useDropped(host, [...new Set(items.map(counterpartOf))]);
  const menu = { id: 'heading-more', label: t('More'), items: droppedItems(items, dropped) };
  return <div ref={host} className="studio-heading-more" hidden>
    <MenuButton menu={menu} row={row} tooltip={menu.label}>⋯</MenuButton>
  </div>;
}

const counterpartOf = (item: HeadingMoreItem) => item.counterpart ?? item.id;

export const droppedItems = (items: readonly HeadingMoreItem[], dropped: readonly string[]) =>
  items.filter(item => dropped.includes(counterpartOf(item)));

/** Hides counterparts, in order, until the heading stops overflowing; returns the names it hid. */
export function fitHeading(header: HTMLElement, more: HTMLElement, names: readonly string[]) {
  const parts = names.map(name => header.querySelector<HTMLElement>('[data-heading-item="' + name + '"]'));
  for (const part of parts) part?.removeAttribute('data-dropped');
  more.hidden = true;
  const dropped: string[] = [];
  for (const [index, part] of parts.entries()) {
    if (header.scrollWidth <= header.clientWidth) break;
    if (!part) continue;
    part.setAttribute('data-dropped', '');
    more.hidden = false;
    dropped.push(names[index]!);
  }
  return dropped;
}

function useDropped(host: RefObject<HTMLElement | null>, names: readonly string[]) {
  const [dropped, setDropped] = useState<readonly string[]>([]);
  const latest = useRef(names);
  latest.current = names;
  const measure = useRef(() => {
    const more = host.current;
    const header = more?.closest<HTMLElement>('.studio-page-header');
    // A hidden page has no width to fit into; it is measured again when shown.
    if (!more || !header?.clientWidth) return;
    const next = fitHeading(header, more, latest.current);
    setDropped(last => last.join() === next.join() ? last : next);
  });
  useLayoutEffect(() => measure.current());
  useEffect(() => {
    const header = host.current?.closest('.studio-page-header');
    if (!header) return;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(header);
    // Text is wider or narrower once the font has loaded.
    void document.fonts.ready.then(() => measure.current());
    return () => observer.disconnect();
  }, [host]);
  return dropped;
}

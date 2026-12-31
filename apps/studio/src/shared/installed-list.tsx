import { useState, type ReactNode } from 'react';
import { useT } from '@jini-ai/ui';
import { LoadFailureNotice } from '@jini-ai/ui/panel-kit';
import { Button, Spinner, Switch } from '@jini-ai/ui-kit/react';
import type { Failure } from '@sanaa/contracts';
import { failureText } from './use-section.js';

export type InstalledRow = {
  id: string;
  name: string;
  description?: string | null;
  /** Already translated: a version, an address, where the item came from. */
  facts?: readonly string[];
  /** Absent where this item cannot be switched. */
  toggle?: { on: boolean; change(on: boolean): void };
  /** Absent where this item cannot be removed here. */
  remove?(): void;
  /** What "expand to read" shows. */
  details?: { label: string; content(): ReactNode };
};

type ListProps = { label: string; rows: readonly InstalledRow[]; empty: ReactNode; loaded: boolean; busy: boolean; error?: Failure; retry(): void };

/**
 * The installed items of one section: on or off, remove, and expand to read. Every section page draws its list with
 * this, so a list from Jini can replace it in this one place.
 */
export function InstalledList({ label, rows, empty, loaded, busy, error, retry }: ListProps) {
  const t = useT();
  return <>
    {error && <LoadFailureNotice size="inline" message={t('Studio could not load this.')} detail={failureText(error, t)}
      onRetry={retry} retryLabel={t('Try again')} retryingLabel={t('Trying again…')}/>}
    {!loaded && <Spinner label={t('Loading page')}/>}
    {loaded && !rows.length && !error && empty}
    {rows.length > 0 && <ul className="installed-list" aria-label={t(label)}>
      {rows.map(row => <Item key={row.id} row={row} busy={busy}/>)}
    </ul>}
  </>;
}

function Item({ row, busy }: { row: InstalledRow; busy: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { name, description, facts, toggle, remove, details } = row;
  return <li className="installed-row panel">
    <div className="installed-row-head">
      <div className="installed-row-text">
        <h3>{name}</h3>
        {description && <p>{description}</p>}
        {facts?.map(fact => <small key={fact}>{fact}</small>)}
      </div>
      <div className="installed-row-actions">
        {details && <Button variant="secondary" attrs={{ 'aria-expanded': open }} onPress={() => setOpen(value => !value)}>
          {open ? t('Hide') : t(details.label)}</Button>}
        {toggle && <Switch label={toggle.on ? t('On') : t('Off')} attrs={{ 'aria-label': t('Use {name}', { name }) }}
          checked={toggle.on} disabled={busy} onCheckedChange={({ checked }) => toggle.change(checked)}/>}
        {remove && <Button variant="danger" attrs={{ 'aria-label': t('Remove {name}', { name }) }} disabled={busy}
          onPress={() => remove()}>{t('Remove')}</Button>}
      </div>
    </div>
    {details && open && <div className="installed-row-details">{details.content()}</div>}
  </li>;
}

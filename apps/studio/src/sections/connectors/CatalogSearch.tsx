import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button, Notice, Spinner, TextField } from '@jini-ai/ui-kit/react';
import { failureText } from '../../shared/use-section.js';
import type { connectorsData } from './data.js';

type Search = ReturnType<typeof connectorsData>['search'];
type Reply = Awaited<ReturnType<Search>>;

/** The public connector list. Its names and descriptions come from other people and are shown as plain text. */
export function CatalogSearch({ search, busy, add }: { search: Search; busy: boolean; add(address: string): void }) {
  const t = useT();
  const [words, setWords] = useState('');
  const [reply, setReply] = useState<Reply>();
  const [looking, setLooking] = useState(false);
  async function look(cursor?: string) {
    setLooking(true);
    setReply(await search(words.trim() || undefined, cursor));
    setLooking(false);
  }
  return <>
    <form className="section-field" onSubmit={event => { event.preventDefault(); void look(); }}>
      <TextField label={t('Search the public connector list')} type="search" value={words} onValueChange={({ value }) => setWords(value)}/>
      <Button type="submit" variant="secondary" disabled={looking}>{t('Search')}</Button>
    </form>
    {looking && <Spinner label={t('Loading page')}/>}
    {reply && !reply.ok && <Notice tone="danger">{failureText(reply, t)}</Notice>}
    {reply?.ok && <Results page={reply.value} busy={busy} add={add}/>}
    {reply?.ok && reply.value.nextCursor && <div className="section-actions">
      <Button variant="secondary" disabled={looking} onPress={() => void look(reply.value.nextCursor!)}>{t('More results')}</Button>
    </div>}
  </>;
}

type Page = Extract<Reply, { ok: true }>['value'];

function Results({ page, busy, add }: { page: Page; busy: boolean; add(address: string): void }) {
  const t = useT();
  if (!page.listings.length) return <p>{t('No connectors match.')}</p>;
  return <ul className="installed-list" aria-label={t('Search results')}>
    {page.listings.map(listing => <li className="installed-row-head" key={listing.id}>
      <div className="installed-row-text"><strong>{listing.title}</strong><p>{listing.description}</p></div>
      {listing.endpoint
        ? <Button variant="secondary" attrs={{ 'aria-label': t('Add {name}', { name: listing.title }) }} disabled={busy} onPress={() => add(listing.endpoint!)}>{t('Add')}</Button>
        : <small>{t('Runs on your computer; Studio cannot add it here.')}</small>}
    </li>)}
  </ul>;
}

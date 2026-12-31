import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { RemixIcon, useT } from '@jini-ai/ui';
import type { PaletteEntry } from './entries.js';
import { searchCommands } from './search.js';
import { shortcutHints } from './shortcuts.js';

export const paletteId = 'studio-command-palette';
const listId = paletteId + '-list';
const titleId = paletteId + '-title';
const optionId = (index: number) => listId + '-' + index;

type Props = { entries: readonly PaletteEntry[]; close(): void; choose(entry: PaletteEntry): void };

export function PaletteDialog({ entries, close, choose }: Props) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const [query, setQuery] = useState('');
  const [selected, select] = useState(0);
  const results = searchCommands(entries, query);
  const index = Math.min(selected, results.length - 1);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    input.current?.focus();
    return () => { element?.close(); };
  }, []);
  const activeCommand = results[index]?.id;
  useLayoutEffect(() => {
    if (index >= 0 && activeCommand !== undefined) activeOption.current?.scrollIntoView({ block: 'nearest' });
  }, [index, activeCommand]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || index < 0) return;
    const action = paletteKey(event.key, index, results.length);
    if (action === undefined) return;
    event.preventDefault();
    if (action === 'choose') choose(results[index]!);
    else select(action);
  };
  const activeId = index >= 0 ? optionId(index) : undefined;
  const changeQuery = (value: string) => { setQuery(value); select(0); };
  return <dialog id={paletteId} className="command-palette" ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="command-palette-header">
      <h2 id={titleId}>{t('Command palette')}</h2>
      <button type="button" className="studio-icon-button" onClick={close} aria-label={t('Close command palette')}>
        <RemixIcon name="close-line" size={19}/>
      </button>
    </div>
    <input ref={input} className="command-palette-search" role="combobox" aria-label={t('Search commands')}
      aria-controls={listId} aria-autocomplete="list" aria-expanded="true" aria-activedescendant={activeId}
      placeholder={t('Search commands')} value={query} onKeyDown={onKeyDown} onChange={event => changeQuery(event.target.value)}/>
    <ul id={listId} className="command-palette-options" role="listbox" aria-label={t('Commands')}
      aria-activedescendant={activeId}>
      {results.map((entry, position) => <li key={entry.id} id={optionId(position)} role="option" aria-selected={position === index}
        ref={position === index ? activeOption : undefined} onClick={() => choose(entry)}>
        <CommandLabel entry={entry}/>
      </li>)}
    </ul>
    {index < 0 && <p className="command-palette-empty" role="status">{t('No matching commands.')}</p>}
  </dialog>;
}

function paletteKey(key: string, index: number, length: number) {
  if (key === 'ArrowDown') return (index + 1) % length;
  if (key === 'ArrowUp') return (index + length - 1) % length;
  if (key === 'Enter') return 'choose';
}

function CommandLabel({ entry }: { entry: PaletteEntry }) {
  const t = useT();
  const hints = shortcutHints({ toolId: entry.id, route: entry.id.startsWith('/') ? entry.id : undefined });
  return <>
    <span>{entry.title}{entry.page && <small>{t('Open page')} · {entry.page}</small>}</span>
    {hints.length > 0 && <span className="command-palette-hints">
      {!entry.id.startsWith('/') && <small>{t('In Canvas')}</small>}
      {hints.map(binding => <kbd key={binding.key + ('shift' in binding && binding.shift ? 'Shift' : '')}>
        {formatShortcut(binding, t)}
      </kbd>)}
    </span>}
  </>;
}

type Chord = { key: string; mod?: boolean; alt?: boolean; shift?: boolean };

export function formatShortcut(chord: Chord, t: (key: string) => string) {
  const keys: string[] = [];
  if (chord.mod ?? true) keys.push(t('Cmd/Ctrl'));
  if (chord.alt) keys.push(t('Alt'));
  if (chord.shift) keys.push(t('Shift'));
  keys.push(t(chord.key.length === 1 ? chord.key.toUpperCase() : chord.key));
  return keys.join(' + ');
}

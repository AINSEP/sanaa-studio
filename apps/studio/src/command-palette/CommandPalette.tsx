import './palette.css';
import { RemixIcon, useT } from '@jini-ai/ui';
import { ffmpegStatus, type RouteTable } from '@sanaa/contracts';
import { useEffect, useRef, useState } from 'react';
import type { CatalogTool } from '../shared/api.js';
import { useRead, type Session } from '../shared/hooks.js';
import { installToolId, paletteEntries, type PaletteEntry } from './entries.js';
import { formatShortcut, PaletteDialog, paletteId } from './PaletteDialog.js';
import { globalShortcuts, matchGlobalShortcut, shellNavigationToolId, swallowed } from './shortcuts.js';

type Props = { table: RouteTable; tools: readonly CatalogTool[]; session: Session; go(route: string): void };

export function CommandPalette({ table, tools, session, go }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement>(null);
  const status = useRead({ api: session.api, stamp: session.stamp, id: 'media.ffmpeg.status', args: '{}', schema: ffmpegStatus, enabled: open });
  const show = (source: Element | null) => {
    previousFocus.current = source instanceof HTMLElement ? source : trigger.current;
    setOpen(true);
  };
  const close = () => {
    const previous = previousFocus.current;
    setOpen(false);
    // The modal makes the rest of the page inert until its layout cleanup closes it.
    requestAnimationFrame(() => {
      if (document.getElementById(paletteId)) return;
      if (previous?.isConnected && !previous.closest('[hidden]')) previous.focus();
      else trigger.current?.focus();
    });
  };
  const choose = ({ command }: PaletteEntry) => {
    close();
    runCommand(command, { session, go });
  };
  useGlobalShortcuts({ open, show, go });
  const openFromToolbar = () => show(trigger.current);
  const label = t('Open command palette');
  return <>
    <button ref={trigger} className="studio-icon-button" type="button" aria-label={label} aria-haspopup="dialog"
      aria-controls={open ? paletteId : undefined} aria-keyshortcuts="Meta+K Control+K"
      title={label + ' (' + formatShortcut(globalShortcuts[0], t) + ')'} onClick={openFromToolbar}>
      <RemixIcon name="search-line" size={19}/>
    </button>
    {open && <PaletteDialog close={close} choose={choose}
      entries={paletteEntries({ table, tools, t, canInstall: !!status?.installerAvailable && !status.ready })}/>}
  </>;
}

function runCommand(command: PaletteEntry['command'], { session, go }: Pick<Props, 'session' | 'go'>) {
  if (command.toolId === installToolId) {
    void session.invoke('media.ffmpeg.install', {});
    return;
  }
  const { route } = command;
  if (command.toolId === shellNavigationToolId) {
    void session.invoke('studio.shell.navigate', { route }).then(result => { if (result) go(route); });
    return;
  }
  go(route);
}

function useGlobalShortcuts({ open, show, go }: Pick<Props, 'go'> & { open: boolean; show(source: Element | null): void }) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const binding = matchGlobalShortcut(event);
      if (!binding || event.getModifierState('AltGraph')) return;
      if (open && 'route' in binding) return;
      event.preventDefault();
      if (open || event.repeat) return;
      if ('route' in binding) go(binding.route);
      else show(document.activeElement);
    }
    // Canvas handles its gestures inside the React tree before this window listener.
    const early = (event: KeyboardEvent) => { if (swallowed(event.target)) onKeyDown(event); };
    window.addEventListener('keydown', early, true);
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', early, true); window.removeEventListener('keydown', onKeyDown); };
  }, [open, show, go]);
}

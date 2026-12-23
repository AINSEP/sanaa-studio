import { useContext, useEffect, useRef, useState } from 'react';
import { canvasMediaLinks, canvasShortcuts } from '@sanaa/contracts';
import { z } from 'zod';
import { useRead, type Session, useReadState } from '../shared/hooks.js';
import { pollWhileVisible } from '../shared/visible-poll.js';
import { PageActive } from '../shell/page-slots.js';
import type { Target } from './canvas-edit-model.js';

const entry = z.object({ command: z.string(), revision: z.number() });
const historySchema = z.object({ undo: z.array(entry), redo: z.array(entry), limit: z.number() });
const shortcutsSchema: z.ZodType<typeof canvasShortcuts> = z.array(z.object({
  action: z.enum(['delete', 'left', 'right', 'up', 'down', 'clear', 'selectAll', 'copy', 'paste', 'duplicate', 'undo', 'redo']),
  key: z.enum(['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'a', 'c', 'v', 'd', 'z', 'y']),
  mod: z.boolean(), shift: z.boolean(),
}));
const clipboardSchema = z.object({ count: z.number() });

export function useEditorReads(session: Session, target: Target, hasImages: boolean) {
  const { api, stamp } = session;
  const { documentId, artboardId } = target;
  const historyRead = useReadState({ api, stamp, id: 'canvas.history.list', args: JSON.stringify({ documentId }), schema: historySchema, enabled: !!documentId }), history = historyRead.value;
  const clipboardRead = useReadState({ api, stamp, id: 'canvas.clipboard.get', args: '{}', schema: clipboardSchema, enabled: !!documentId }), clipboard = clipboardRead.value;
  const shortcutsRead = useReadState({ api, stamp: 0, id: 'canvas.shortcuts.list', args: '{}', schema: shortcutsSchema, enabled: !!documentId }), shortcuts = shortcutsRead.value;
  const ticks = useMediaPoll(hasImages);
  const links = useRead({ api, stamp: stamp + ticks, id: 'canvas.media.links', args: JSON.stringify({ documentId, artboardId }), schema: canvasMediaLinks,
    enabled: !!artboardId && hasImages });
  return { failures: [historyRead, clipboardRead, shortcutsRead], history, clipboard, shortcuts, links: hasImages ? links ?? [] : [] };
}

export function useMediaPoll(active: boolean) {
  const [ticks, tick] = useState(0);
  const onScreen = useContext(PageActive);
  const missed = useRef(false);
  useEffect(() => {
    if (!active) return;
    if (!onScreen) { missed.current = true; return; }
    const run = () => tick(value => value + 1);
    // A page shown again reads at once.
    if (missed.current) run();
    missed.current = false;
    // The library may change outside Studio. Recheck only while an artboard has image links and can be seen.
    return pollWhileVisible(run, 4000);
  }, [active, onScreen]);
  return ticks;
}

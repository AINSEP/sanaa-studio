import { useContext, useEffect, useRef, useState } from 'react';
import { canvasClipboard as clipboardSchema, canvasHistory as historySchema, canvasMediaLinks, canvasShortcutList as shortcutsSchema } from '@sanaa/contracts';
import { type Session, useReadState } from '../shared/hooks.js';
import { pollWhileVisible } from '../shared/visible-poll.js';
import { PageActive } from '../shell/page-slots.js';
import type { Target } from './canvas-edit-model.js';

export function useEditorReads(session: Session, target: Target, poll: { pollStamp: number; hasImages: boolean }) {
  const { api, stamp } = session;
  const { documentId, artboardId } = target;
  const historyRead = useReadState({ api, stamp: target.revision ?? 0, id: 'canvas.history.list', args: JSON.stringify({ documentId }), schema: historySchema, enabled: !!documentId }), history = historyRead.value;
  const clipboardRead = useReadState({ api, stamp, pollStamp: poll.pollStamp, id: 'canvas.clipboard.get', args: '{}', schema: clipboardSchema, enabled: !!documentId }), clipboard = clipboardRead.value;
  const shortcutsRead = useReadState({ api, stamp: 0, id: 'canvas.shortcuts.list', args: '{}', schema: shortcutsSchema, enabled: !!documentId }), shortcuts = shortcutsRead.value;
  const links = useReadState({ api, stamp, pollStamp: poll.pollStamp, id: 'canvas.media.links', args: JSON.stringify({ documentId, artboardId }), schema: canvasMediaLinks,
    enabled: !!artboardId && poll.hasImages }).value;
  return { failures: [historyRead, clipboardRead, shortcutsRead], history, clipboard, shortcuts, links: poll.hasImages ? links ?? [] : [] };
}

export function useCanvasPoll() {
  const [ticks, tick] = useState(0);
  const onScreen = useContext(PageActive);
  const missed = useRef(false);
  useEffect(() => {
    if (!onScreen) { missed.current = true; return; }
    const run = () => tick(value => value + 1);
    // A page shown again reads at once.
    if (missed.current) run();
    missed.current = false;
    // Other tabs and tools can change the artboard or its media links.
    return pollWhileVisible(run, 4000);
  }, [onScreen]);
  return ticks;
}

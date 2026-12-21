import { useRef, useState } from 'react';
import { document, type CanvasDocument } from '@sanaa/contracts';
import type { Target } from './canvas-edit-model.js';

export type CanvasWrite = (target: Target) => Promise<unknown>;
export type SaveCanvas = (write: CanvasWrite) => Promise<unknown>;

export function useCanvasSave(refresh: () => void) {
  const [latest, setLatest] = useState<CanvasDocument>();
  const [pending, count] = useState(0);
  const [failed, markFailed] = useState(false);
  const confirmed = useRef<CanvasDocument | undefined>(undefined);
  const lane = useRef<Promise<unknown>>(Promise.resolve());
  function accept(raw: unknown) {
    const parsed = document.safeParse(raw);
    if (!parsed.success) return;
    const next = parsed.data;
    if (confirmed.current?.id === next.id && confirmed.current.revision > next.revision) return;
    confirmed.current = next;
    setLatest(next);
  }
  function rebased(target: Target) {
    const own = confirmed.current?.id === target.documentId ? confirmed.current?.revision : undefined;
    return own === undefined ? target : { ...target, revision: Math.max(target.revision ?? 0, own) };
  }
  async function send(target: Target, write: CanvasWrite) {
    let result: unknown;
    try {
      result = await write(rebased(target));
      accept(result);
      return result;
    } finally {
      markFailed(result === undefined);
      if (result === undefined) refresh();
      count(value => value - 1);
    }
  }
  /** Edits can outpace the server. Send them in order, each against the revision that the one before it produced. */
  function queue(target: Target, write: CanvasWrite) {
    count(value => value + 1);
    const result = lane.current.then(() => send(target, write));
    lane.current = result.catch(() => undefined);
    return result;
  }
  return { latest, queue, status: pending ? 'saving' as const : failed ? 'failed' as const : 'saved' as const };
}

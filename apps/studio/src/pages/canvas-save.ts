import { useRef, useState } from 'react';
import { document, type CanvasDocument } from '@sanaa/contracts';
import type { Target } from './canvas-edit-model.js';

export type CanvasWrite = (target: Target) => Promise<unknown>;
type ReadSelection = () => Promise<string[] | undefined>;
type SelectionWrite = (target: Target, ids: string[]) => Promise<unknown>;
export type SaveCanvas = (write: CanvasWrite) => Promise<unknown>;
export type SaveSelection = (write: SelectionWrite, minimum?: number) => Promise<unknown>;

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
    }
  }
  /** Edits can outpace the server. Send them in order, each against the revision that the one before it produced. */
  function enqueue(task: () => Promise<unknown>) {
    count(value => value + 1);
    const result = lane.current.then(task).finally(() => count(value => value - 1));
    lane.current = result.catch(() => undefined);
    return result;
  }
  const queue = (target: Target, write: CanvasWrite) => enqueue(() => send(target, write));
  function selectionQueue(target: Target, readSelection: ReadSelection): SaveSelection {
    return (write, minimum = 1) => {
      const selection = readSelection();
      return enqueue(async () => {
        const ids = await selection;
        if (ids && ids.length >= minimum) return send(target, next => write(next, ids));
      });
    };
  }
  return { latest, queue, selectionQueue, status: pending ? 'saving' as const : failed ? 'failed' as const : 'saved' as const };
}

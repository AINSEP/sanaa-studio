import { createCommandHistoryRecorder, type CommandHistoryStep } from '@jini-ai/core';

type Entry = { revision: number; command: string };
type Stacks<T> = { past: T[]; future: T[] };
type Limits<T> = {
  entryLimit: number;
  byteLimit: number;
  measureEntry(entry: T): number;
  stackOverhead(count: number): number;
};

export function appendHistory<T extends Entry>(history: Stacks<T>, latest: T, limits: Limits<T>): Stacks<T> {
  const entries = new Map<CommandHistoryStep, { value: T; size?: number }>();
  function adapt(value: T): CommandHistoryStep {
    // The append-only port retains the original DTO as an opaque payload owned by Sanaa.
    const step = { id: String(value.revision), actor: 'studio', label: value.command, undo: null, redo: null };
    entries.set(step, { value });
    return step;
  }
  const recorder = createCommandHistoryRecorder({}, {
    entryLimit: limits.entryLimit,
    byteLimit: limits.byteLimit,
    deduplicateById: false,
    measureSize: ({ past }) => past.reduce((size, step) => {
      const entry = entries.get(step)!;
      entry.size ??= limits.measureEntry(entry.value);
      return size + entry.size;
    }, limits.stackOverhead(past.length)),
  });
  const stacks = { past: history.past.map(adapt), future: history.future.map(adapt) };
  const { past, future } = recorder.append({ history: stacks, step: adapt(latest) });
  const restore = (step: CommandHistoryStep) => entries.get(step)!.value;
  return { past: past.map(restore), future: future.map(restore) };
}

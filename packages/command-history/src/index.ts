import { createCommandHistoryRecorder, type CommandHistoryStep } from '@jini-ai/core';

type Entry = { revision: number; command: string };
type Stacks<T> = { past: T[]; future: T[] };
type Limits<T> = {
  entryLimit: number;
  byteLimit: number;
  measureEntry(entry: T): number;
  stackOverhead(count: number): number;
};

type MeasuredEntry<T> = { entry: T; measure(): number };

export function appendHistory<T extends Entry>(history: Stacks<T>, latest: T, limits: Limits<T>): Stacks<T> {
  function adapt(entry: T): CommandHistoryStep<MeasuredEntry<T>> {
    let size: number | undefined;
    const payload = { entry, measure: () => size ??= limits.measureEntry(entry) };
    return { id: String(entry.revision), actor: 'studio', label: entry.command, undo: payload, redo: payload };
  }
  const recorder = createCommandHistoryRecorder<MeasuredEntry<T>>({}, {
    entryLimit: limits.entryLimit,
    byteLimit: limits.byteLimit,
    deduplicateById: false,
    measureSize: ({ past }) => past.reduce((size, step) => size + step.undo!.measure(), limits.stackOverhead(past.length)),
  });
  const stacks = { past: history.past.map(adapt), future: history.future.map(adapt) };
  const { past, future } = recorder.append({ history: stacks, step: adapt(latest) });
  const restore = (step: CommandHistoryStep<MeasuredEntry<T>>) => step.undo!.entry;
  return { past: past.map(restore), future: future.map(restore) };
}

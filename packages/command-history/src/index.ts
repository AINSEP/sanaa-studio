import { createCommandHistoryRecorder, type CommandHistoryStep } from '@jini-ai/core';

type Entry = { revision: number; command: string };
type Stacks<T> = { past: T[]; future: T[] };
type Limits<T> = {
  entryLimit: number;
  byteLimit: number;
  measureEntry(entry: T): number;
  stackOverhead(count: number): number;
};

type MeasuredStep<T> = CommandHistoryStep<T> & { undo: T; measure(): number };

export function appendHistory<T extends Entry>(history: Stacks<T>, latest: T, limits: Limits<T>): Stacks<T> {
  function adapt(value: T): CommandHistoryStep {
    let size: number | undefined;
    const step: MeasuredStep<T> = {
      id: String(value.revision), actor: 'studio', label: value.command, undo: value, redo: value,
      measure: () => size ??= limits.measureEntry(value),
    };
    // Jini's append-only recorder preserves the supplied steps but still types them as JSON steps.
    return step as CommandHistoryStep;
  }
  const measured = (step: CommandHistoryStep) => step as MeasuredStep<T>;
  const recorder = createCommandHistoryRecorder({}, {
    entryLimit: limits.entryLimit,
    byteLimit: limits.byteLimit,
    deduplicateById: false,
    measureSize: ({ past }) => past.reduce((size, step) => size + measured(step).measure(), limits.stackOverhead(past.length)),
  });
  const stacks = { past: history.past.map(adapt), future: history.future.map(adapt) };
  const { past, future } = recorder.append({ history: stacks, step: adapt(latest) });
  const restore = (step: CommandHistoryStep) => measured(step).undo;
  return { past: past.map(restore), future: future.map(restore) };
}

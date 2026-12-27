import { pageSnapshot, type PageSnapshot } from '@sanaa/contracts';

let recorded: { value: unknown } | undefined;
let shown = true;

/** Remembers what the mounted view shows. The returned cleanup forgets it unless a newer view has replaced it. */
export function recordPageSnapshot(value: unknown) {
  const entry = { value };
  recorded = entry;
  return () => { if (recorded === entry) recorded = undefined; };
}

/** Workspace views stay mounted behind Settings and the other shell pages, so the shell says whether one is on screen. */
export function showPageSnapshot(visible: boolean) { shown = visible; }

export function readPageSnapshot(): PageSnapshot | undefined {
  return shown ? parsePageSnapshot(recorded?.value) : undefined;
}

/** Never throws: a view that reports something that does not fit is left out. */
export function parsePageSnapshot(value: unknown): PageSnapshot | undefined {
  return pageSnapshot.safeParse(value).data;
}

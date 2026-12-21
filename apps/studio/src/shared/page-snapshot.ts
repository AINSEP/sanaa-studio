import { pageSnapshot, pageSnapshotSelectionLimit, type PageSnapshot } from '@sanaa/contracts';
import { z } from 'zod';

const selection = z.looseObject({ selectedIds: z.array(z.unknown()) });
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

/** Never throws: an over-long selection is cut to the limit, and anything else that does not fit is left out. */
export function parsePageSnapshot(value: unknown): PageSnapshot | undefined {
  const page = selection.safeParse(value).data;
  return pageSnapshot.safeParse(page && { ...page, selectedIds: page.selectedIds.slice(0, pageSnapshotSelectionLimit) }).data;
}

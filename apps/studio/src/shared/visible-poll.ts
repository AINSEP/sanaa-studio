import { startVisibleInterval, type VisibilitySource } from '@jini-ai/ui/visible-interval';

/** Where there is no document, as under Node, there is no window to hide. */
const alwaysVisible: VisibilitySource = { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined };

/**
 * Calls `run` every `ms` while the window is visible, and at once when it is shown again, so nothing on screen waits a
 * turn to catch up. Returns the stop.
 */
export function pollWhileVisible(run: () => void, ms: number, doc: VisibilitySource = globalThis.document ?? alwaysVisible) {
  return startVisibleInterval({ tick: run, periodMs: ms }, { doc });
}

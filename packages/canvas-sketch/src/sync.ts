import type { CanvasIntent, CanvasScene } from '@sanaa/canvas/engine';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { sketchIntent } from './gestures.js';

type Elements = readonly ExcalidrawElement[];
type SyncOptions = {
  /** The live native scene. `editing` is true while a stroke or a layer is still under the pointer. */
  scene: { read(): Elements; write(elements: Elements): void; editing(): boolean };
  frame(): CanvasScene;
  send(intent: CanvasIntent): Promise<boolean>;
  newId(): string;
};

// Excalidraw edits its elements in place, so anything kept for comparison must be a copy.
const copies = (elements: Elements) => elements.map(el => ({ ...el }));

function applied(shown: Elements, intent: CanvasIntent, live: Elements): Elements {
  const now = new Map(live.map(el => [el.id, el]));
  if (intent.kind !== 'ink') return shown.map(el => now.get(el.id) ?? el);
  return [...shown.filter(el => !intent.remove.includes(el.id)), ...intent.strokes.flatMap(({ id }) => now.get(id) ?? [])];
}

/**
 * Keeps the native scene and the document in step. One save runs at a time. New document content waits while a save or a
 * gesture is under way, so whatever is drawn in the meantime is still there to be saved next.
 */
export function createSketchSync({ scene, frame, send, newId }: SyncOptions) {
  let base: Elements = [];
  let shown: Elements = [];
  let stale = false, saving = false, released = false;
  const names = new Map<string, string>();
  const named = (el: ExcalidrawElement) => ({ ...el, id: names.get(el.id) ?? el.id });

  // A new stroke that produced no edit (off the artboard, or not storable) would otherwise look saved.
  const orphaned = (seen: Elements) => {
    const known = new Set(shown.map(el => el.id));
    return seen.some(el => el.type === 'freedraw' && !el.isDeleted && !known.has(named(el).id));
  };
  function show(unsaved: Elements = []) {
    scene.write([...copies(base), ...unsaved]);
    shown = copies(base);
    names.clear();
    stale = false;
  }
  async function commit(): Promise<void> {
    released = false;
    if (saving || scene.editing()) return;
    const seen = copies(scene.read());
    const { board, layers } = frame();
    const intent = sketchIntent({ base: shown, actual: seen.map(named), board, layers, newId(native) {
      const id = newId();
      names.set(native, id);
      return id;
    } });
    if (!intent) return stale || orphaned(seen) ? show() : undefined;
    const next = applied(shown, intent, seen.map(named));
    saving = true;
    stale = false;
    // The save status already reports a failure. Here it only means that the edit did not happen.
    const ok = await send(intent).catch(() => false);
    saving = false;
    if (ok) {
      shown = next;
      // The saved edit comes back as a new projection, which also picks up later strokes. It may already be here.
      return stale ? commit() : undefined;
    }
    const tried = new Set(seen.map(el => el.id));
    show(scene.read().filter(el => !tried.has(el.id)));
    return commit();
  }
  return {
    commit,
    /** The pointer went up. `commit` follows on the next frame, when Excalidraw has finished the stroke. */
    release() { released = true; },
    project(next: Elements) {
      base = next;
      stale = true;
      if (!released) void commit();
    },
  };
}

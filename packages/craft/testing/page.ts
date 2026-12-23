/** A stand-in for an embedded editor and the Studio page that frames it, for testing a module's page driver. */
type Listener = (event: unknown) => void;
type FakeEditor = {
  /** The page object the editor publishes on its window, by name. */
  api?: Record<string, object>;
  /** What a file posted to the editor does. */
  opened?(file: { type: string; name: string; bytes: ArrayBuffer }): void;
  /** The canvas and any other element by ID; the canvas gets the shortcuts. */
  elements?: Record<string, object>;
  pressed?(key: { type: string; key: string; code: string; ctrlKey: boolean; metaKey: boolean }): void;
};
const origin = 'http://studio.test';

export function framedEditor({ api = {}, opened, elements = {}, pressed }: FakeEditor) {
  const listeners = new Set<Listener>();
  const input = new Map<string, Set<Listener>>();
  const canvas = { focus() {}, dispatchEvent: (event: Parameters<NonNullable<typeof pressed>>[0]) => { pressed?.(event); return true; } };
  const view = {
    ...api, File, Blob, Event,
    KeyboardEvent: class { constructor(readonly type: string, init: object) { Object.assign(this, init); } },
    postMessage: (message: Parameters<NonNullable<typeof opened>>[0]) => opened?.(message),
    document: { getElementById: (id: string) => elements[id] ?? canvas, querySelector: () => canvas },
    addEventListener: (type: string, listener: Listener) => { input.set(type, (input.get(type) ?? new Set()).add(listener)); },
    removeEventListener: (type: string, listener: Listener) => { input.get(type)?.delete(listener); },
  };
  const host = {
    location: { origin }, setTimeout: (done: () => void, ms: number) => setTimeout(done, Math.min(ms, 20)), clearTimeout,
    addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  };
  const frame = { contentWindow: view, ownerDocument: { defaultView: host, visibilityState: 'visible', activeElement: null } };
  return {
    frame: frame as unknown as HTMLIFrameElement,
    /** A message from the editor, or from elsewhere. */
    post: (data: object, from: { origin?: string; source?: unknown } = {}) => {
      for (const listener of Array.from(listeners)) listener({ data, origin: from.origin ?? origin, source: from.source ?? view });
    },
    /** The owner's own click or key in the editor. */
    touch: (type: 'pointerup' | 'keyup') => { for (const listener of input.get(type) ?? []) listener({ isTrusted: true }); },
  };
}

export const encode = (text: string) => new TextEncoder().encode(text);
export const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

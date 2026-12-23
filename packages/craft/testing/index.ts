import type { CraftEngine, CraftRun } from '../src/ports.js';
import type { CatalogEntry } from '../src/catalog.js';

export const catalogEntries: readonly CatalogEntry[] = [
  { id: 'edit.crop', label: 'Crop image', params: 'width, height' },
  { id: 'edit.flip', label: 'Flip image', params: 'axis' },
  { id: 'read.size', label: 'Read image size', params: '' },
];

/** Record verified run requests and let a test supply the engine output or throw a typed failure. */
export function fakeCraftEngine<T>(run: (request: CraftRun) => Promise<T>) {
  const requests: CraftRun[] = [];
  const engine: CraftEngine<CraftRun, T> = {
    presence: () => ({ ok: true }),
    status: () => Promise.resolve({ ready: true, engine: { id: 'test-craft', version: '1.0.0' } }),
    async runAny(request) {
      request.signal.throwIfAborted();
      requests.push(request);
      return run(request);
    },
  };
  return { engine, requests };
}

/** Document bytes as text and back, for fake engines and fake editors. */
export const encode = (text: string) => new TextEncoder().encode(text);
export const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

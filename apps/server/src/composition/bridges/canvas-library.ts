import type { ResolveText } from '@sanaa/canvas/engine';
import { linkedMedia } from './linked-media.js';
import type { createMediaFiles } from '../../adapters/media/files.js';
import { createSharpRenderer } from '../../adapters/canvas/renderer.js';
import type { mountLibrary } from '../slices/media-library.js';

export function canvasLibrary(required: { root: string; library: ReturnType<typeof mountLibrary>; files: Awaited<ReturnType<typeof createMediaFiles>>; outline: ResolveText }) {
  const { service } = required.library;
  const media = linkedMedia(service);
  const file = async (id: string) => (await media.requireAsset(id, 'image')).file;
  return {
    renderer: createSharpRenderer({ root: required.root, file, outline: required.outline, derived: service.derived, seal: required.files.seal }),
    imageAvailable: (id: string) => media.available(id, 'image'),
    requireImage: async (id: string) => { await file(id); },
  };
}


import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CanvasExport, CanvasRenderer } from '@sanaa/canvas';
import type { OutlineLine, ResolveText } from '@sanaa/canvas/engine';
import type { DerivedAsset } from '@sanaa/media-library';
import { linkedMedia } from './linked-media.js';
import type { createMediaFiles } from '../../adapters/media/files.js';
import { createSharpRenderer } from '../../adapters/canvas/renderer.js';
import type { mountLibrary } from '../slices/media-library.js';

export function canvasLibrary(required: { root: string; library: ReturnType<typeof mountLibrary>; files: Awaited<ReturnType<typeof createMediaFiles>>; outline: ResolveText; line: OutlineLine }) {
  const { service } = required.library;
  const media = linkedMedia(service);
  const file = async (id: string) => (await media.requireAsset(id, 'image')).file;
  return {
    renderer: libraryRenderer({ root: required.root, derived: service.derived, freeName: required.library.repos.freeName, seal: required.files.seal,
      pictures: createSharpRenderer({ file, outline: required.outline, line: required.line }) }),
    imageAvailable: (id: string) => media.available(id, 'image'),
    requireImage: async (id: string) => { await file(id); },
  };
}

/** Keeps an exported artboard in the Library as a sealed file that remembers its source images. */
function libraryRenderer(required: {
  root: string; pictures: ReturnType<typeof createSharpRenderer>;
  derived(asset: DerivedAsset): ReturnType<CanvasRenderer['exportPng']>;
  seal: Awaited<ReturnType<typeof createMediaFiles>>['seal'];
  freeName(name: string): Promise<string>;
}): CanvasRenderer {
  const keep = (input: CanvasExport, format: 'png' | 'svg', picture: Buffer | string) => inDirectory(required.root, async directory => {
    const path = join(directory, 'artboard.' + format);
    await writeFile(path, picture, { mode: 0o600 });
    // The name comes from the document, so a second export of it, or of another of its artboards, takes a number.
    const name = await required.freeName(input.name);
    return required.derived({ id: input.id, name, ...await required.seal(path), provenance: provenance(input, `canvas.export.${format}`) });
  });
  return {
    previewPng: required.pictures.previewPng,
    exportPng: async input => keep(input, 'png', await required.pictures.png(input.artboard)),
    exportSvg: async input => keep(input, 'svg', await required.pictures.svg(input.artboard)),
  };
}

function provenance(input: CanvasExport, operation: 'canvas.export.png' | 'canvas.export.svg') {
  return {
    sourceIds: input.artboard.layers.flatMap(layer => layer.content.kind === 'image' ? [layer.content.assetId] : []),
    operation, params: { documentId: input.documentId, artboardId: input.artboard.id, revision: input.revision },
  };
}

async function inDirectory<T>(root: string, run: (directory: string) => Promise<T>) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(root, 'canvas-'));
  try { return await run(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

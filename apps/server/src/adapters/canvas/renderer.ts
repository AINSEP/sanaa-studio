import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { rasterMime, Refusal, type FileRef } from '@sanaa/contracts';
import type { CanvasRenderer } from '@sanaa/canvas';
import type { DerivedAsset } from '@sanaa/media-library';
import type { createMediaFiles } from '../media/files.js';
import { renderSvg, type ResolveText } from '@sanaa/canvas/engine';

export function createSharpRenderer(required: {
  root: string; file(id: string): Promise<FileRef>; derived(asset: DerivedAsset): ReturnType<CanvasRenderer['exportPng']>;
  outline: ResolveText; seal: Awaited<ReturnType<typeof createMediaFiles>>['seal'];
}): CanvasRenderer {
  return {
    async exportPng(input) {
      await mkdir(required.root, { recursive: true, mode: 0o700 });
      const directory = await mkdtemp(join(required.root, 'canvas-'));
      const path = join(directory, 'artboard.png');
      try {
        const svg = await renderSvg({ board: input.artboard, image: imageResolver(required.file), text: textResolver(required.outline) });
        await sharp(Buffer.from(svg)).png().toFile(path);
        return await required.derived({ id: input.id, name: input.name, ...await required.seal(path),
          provenance: { sourceIds: input.artboard.layers.flatMap(layer => layer.content.kind === 'image' ? [layer.content.assetId] : []),
            operation: 'canvas.export.png', params: { documentId: input.documentId, artboardId: input.artboard.id, revision: input.revision } } });
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

function imageResolver(file: (id: string) => Promise<FileRef>) {
  let used = 0;
  const cache = new Map<string, string>();
  const account = (result: string) => {
    used += result.length;
    if (used > 32 * 1024 * 1024) throw new Refusal('busy', 'The artboard contains too much embedded image data.');
    return result;
  };
  return async (id: string) => {
    const prior = cache.get(id);
    if (prior) return account(prior);
    const source = await file(id);
    if (!rasterMime.safeParse(source.mime).success) throw new Refusal('invalid_input', 'Image layers must refer to an image asset.');
    const image = await sharp(source.path, { limitInputPixels: 32_000_000 }).resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    const result = account('data:image/png;base64,' + image.toString('base64'));
    cache.set(id, result);
    return result;
  };
}

function textResolver(outline: ResolveText): ResolveText {
  let used = 0;
  return async input => {
    const result = await outline(input);
    used += result?.length ?? 0;
    // Bound the size of the accumulated SVG before handing it to the rasterizer.
    if (used > 12 * 1024 * 1024) throw new Refusal('busy', 'The artboard contains too much outlined text. Split it into smaller artboards.');
    return result;
  };
}

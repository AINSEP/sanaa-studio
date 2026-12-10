import { useMemo } from 'react';
import type { Asset, CanvasInspectorContext, Layer, SelectedImage } from '@sanaa/contracts';
import { useHostReads, type Session } from '../shared/hooks.js';

type Source = {
  t(key: string): string; documentId?: string; selection: readonly string[]; layer?: Layer;
  images: readonly Asset[]; links: readonly { layerId: string; state: 'available' | 'missing' }[];
};

/** The image layer when it is the only selected layer, with its Library details and whether its asset is gone. */
export function selectedImage(source: Omit<Source, 't' | 'documentId'>): SelectedImage | undefined {
  const { layer, selection } = source;
  if (!layer || selection.length !== 1 || layer.id !== selection[0] || layer.content.kind !== 'image') return undefined;
  const assetId = layer.content.assetId;
  const asset = source.images.find(item => item.id === assetId);
  const missing = source.links.some(link => link.layerId === layer.id && link.state === 'missing');
  return { layerId: layer.id, assetId, width: asset?.probe.width, height: asset?.probe.height, mime: asset?.mime, missing };
}

/** The narrow, read-only canvas snapshot module inspector panels receive. Tool calls go through the Studio session. */
export function useInspectorContext(source: Source, session: Pick<Session, 'api' | 'invoke' | 'refresh'>): CanvasInspectorContext {
  const { t, documentId, selection, layer, images, links } = source;
  const { api, invoke } = session;
  const { read, followJob } = useHostReads(api, session.refresh);
  const image = useMemo(() => selectedImage({ selection, layer, images, links }), [selection, layer, images, links]);
  return useMemo(() => ({
    t, documentId, selectionIds: selection, selectedImage: image, assetUrl: api.assetUrl, invoke, read, followJob,
  }), [t, documentId, selection, image, api, invoke, read, followJob]);
}

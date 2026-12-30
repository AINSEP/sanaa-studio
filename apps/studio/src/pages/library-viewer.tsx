import { useEffect, useRef } from 'react';
import { Dialog } from '@jini-ai/ui-kit/react';
import { mediaKindOf, psdMime, type Asset, type MediaKind } from '@sanaa/contracts';
import { assetPreviewUrl, assetUrl } from '../shared/api.js';

/** What a card and the viewer draw a file from. A PSD is drawn from the picture stored inside it. */
export function previewSource(asset: Asset): { kind: MediaKind; url: string } {
  return asset.mime === psdMime ? { kind: 'image', url: assetPreviewUrl(asset.id) } : { kind: mediaKindOf(asset.mime), url: assetUrl(asset.id) };
}

const shown: readonly MediaKind[] = ['image', 'vector', 'video', 'audio'];

/** Whether the viewer can show this file; a document or a project has nothing to look at. */
export const viewable = (asset: Asset) => shown.includes(previewSource(asset).kind);

/** A video file with the browser's own pause, timeline, sound and full-screen controls. It never starts by itself. */
export function VideoPlayer({ asset }: { asset: Asset }) {
  return <video className="video-player" src={assetUrl(asset.id)} controls preload="metadata" playsInline aria-label={asset.name}/>;
}

function Viewed({ asset }: { asset: Asset }) {
  const { kind, url } = previewSource(asset);
  if (kind === 'video') return <VideoPlayer asset={asset}/>;
  if (kind === 'audio') return <audio src={url} controls preload="metadata" aria-label={asset.name}/>;
  return <img data-kind={kind} src={url} alt={asset.name}/>;
}

type Props = { asset: Asset; t(key: string): string; onClose(): void };

/**
 * One file, large, over the page. Its Close button, Escape and a click beside it all call `onClose`; taking a
 * video or a sound out of the page then stops it.
 */
export function MediaViewer({ asset, t, onClose }: Props) {
  const frame = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = frame.current;
    // A modal does not silence what is behind it, such as the column's own player left running.
    for (const player of document.querySelectorAll<HTMLMediaElement>('video, audio')) if (!dialog?.contains(player)) player.pause();
    // The second click of a double click on a card lands beside the window the first one opened; it must not close it.
    const keep = (event: MouseEvent) => { if (event.detail > 1 && event.target === dialog) event.stopPropagation(); };
    dialog?.addEventListener('click', keep);
    return () => dialog?.removeEventListener('click', keep);
  }, []);
  return <Dialog ref={frame} open title={asset.name} closeLabel={t('Close')} onClose={onClose} agentHandle="library-viewer"
    className="studio-confirm media-viewer"><Viewed asset={asset}/></Dialog>;
}

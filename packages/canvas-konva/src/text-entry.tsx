import { useRef, type KeyboardEvent } from 'react';
import type { CanvasIntent, CanvasLayerView } from '@sanaa/canvas/engine';

type Camera = { x: number; y: number; scale: number };

export function TextEntry({ view, camera, label, close, commit }: {
  view: CanvasLayerView; camera: Camera; label: string; close(): void; commit(intent: CanvasIntent): void;
}) {
  const { layer, center, width, height, rotation } = view;
  const done = useRef(false);
  if (layer.content.kind !== 'text') return null;
  const { text: initial, fontSize } = layer.content;
  const editorFontSize = fontSize === undefined ? height * camera.scale * 0.64 : fontSize * camera.scale * 0.8;
  function finish(text: string, cancel = false) {
    if (done.current) return;
    done.current = true;
    if (!cancel && text !== initial) commit({ kind: 'text', id: layer.id, text });
    close();
  }
  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Escape' && (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing)) return;
    event.preventDefault();
    finish(event.currentTarget.value, event.key === 'Escape');
  }
  return <textarea autoFocus aria-label={label} maxLength={1000} defaultValue={initial} onKeyDown={key}
    onBlur={event => finish(event.currentTarget.value)} style={{
      position: 'absolute', left: camera.x + (center.x - width / 2) * camera.scale,
      top: camera.y + (center.y - height / 2) * camera.scale, width: Math.max(64, width * camera.scale),
      height: Math.max(38, height * camera.scale), transform: 'rotate(' + rotation + 'deg)',
      resize: 'none', background: '#fff', color: '#231b36', fontSize: Math.max(14, editorFontSize),
    }}/>;
}

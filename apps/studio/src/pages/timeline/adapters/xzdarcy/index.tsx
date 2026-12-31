import { Button } from '@jini-ai/ui-kit/react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { Timeline, type TimelineEditor, type TimelineState } from '@xzdarcy/react-timeline-editor';
import '@xzdarcy/react-timeline-editor/dist/react-timeline-editor.css';
import './styles.css';
import { compareTime, framesAtOrBefore, frameValue, subtractTime, timeFraction } from '@sanaa/contracts';
import { formatSeconds } from '../../../../shared/time-format.js';
import { timelineItem } from '../../model.js';
import { timelineSourceType, type TimelineIntent, type TimelineModel, type TimelineView, type TimelineViewProps } from '../../port.js';
import { snapTime } from './snap.js';

const rowHeight = 40;
const scaleWidth = 96;
const startLeft = 16;
const unchanged = () => false;

export const XzdarcyTimeline: TimelineView = props => {
  const { model, t, onSeek } = props;
  const timeline = useRef<TimelineState>(null);
  const editor = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const [zoom, setZoom] = useState(0);
  const scale = Math.max(1, Math.round(model.rate * 2 ** zoom));
  const [gesture, reset] = useState(0);
  // The widget mutates its rows on drag/resize. Rebuild the copy after every
  // gesture so a refused edit restores the document's positions.
  const { tracks, selected, rate } = model;
  const snapshot = useMemo(() => ({ tracks, selected, rate, gesture }), [tracks, selected, rate, gesture]);
  const rows = useMemo(() => widgetRows(snapshot), [snapshot]);
  const lastFrame = framesAtOrBefore(model.duration, model.rate);
  const release = useReleasePoint();
  const handlers = widgetHandlers(props, { scale, release, restore: () => reset(value => value + 1) });
  const seek = (value: number) => {
    const at = snapTime(model, value, { radius: scale / scaleWidth * 6, playhead: false });
    const frame = Math.min(at.value, lastFrame);
    timeline.current?.setTime(frame);
    onSeek({ ...at, value: frame });
    return false;
  };
  const focusSeek = (value: number) => {
    editor.current?.focus({ preventScroll: true });
    return seek(value);
  };
  useEffect(() => { timeline.current?.setTime(model.playhead.value); }, [model.playhead.value]);
  return <div ref={editor} className="xzdarcy-timeline" aria-label={t('Timeline editor')} tabIndex={0}
    onKeyDown={event => handleShortcut(event, props)}>
    <ViewControls {...{ model, t, zoom, setZoom, scale, seek, lastFrame }}/>
    <div className="timeline-view-grid" onDragOver={event => permitDrop(event, props)}
      onDrop={event => dropSource(event, props, { scale, scroll: scroll.current, timeline: timeline.current })}>
      <div className="timeline-lane-labels">{model.tracks.map(track => <span key={track.index} title={track.name}>
        {track.name || t(track.kind === 'Video' ? 'Video track' : 'Audio track')}
      </span>)}</div>
      <Timeline ref={timeline} editorData={rows} effects={{}} style={{ width: '100%', height: 58 + rowHeight * rows.length }}
        scale={scale} scaleWidth={scaleWidth} rowHeight={rowHeight} startLeft={startLeft} scaleSplitCount={4}
        minScaleCount={Math.max(6, Math.ceil(frameValue(model.duration, model.rate) / scale) + 2)} autoScroll autoReRender={false}
        disableDrag={props.disabled} onChange={unchanged} onScroll={position => { scroll.current = position.scrollLeft; }}
        onClickTimeArea={focusSeek} onCursorDrag={seek} onCursorDragEnd={seek} {...handlers}
        getScaleRender={value => formatSeconds(value / model.rate * 1000)}
        getActionRender={action => renderAction(action, props)}/>
    </div>
  </div>;
};

function ViewControls({ model, t, zoom, setZoom, scale, seek, lastFrame }: Pick<TimelineViewProps, 'model' | 't'> & {
  zoom: number; setZoom(value: number): void; scale: number; seek(frame: number): void; lastFrame: number;
}) {
  const slide = (event: ChangeEvent<HTMLInputElement>) => seek(event.currentTarget.valueAsNumber);
  return <div className="timeline-view-toolbar">
    <Button variant="secondary" agentHandle="timeline-zoom-out" disabled={zoom >= 10} onPress={() => setZoom(zoom + 1)}>{t('Zoom out')}</Button>
    <Button variant="secondary" agentHandle="timeline-zoom-in" disabled={zoom <= -4 || scale <= 1} onPress={() => setZoom(zoom - 1)}>{t('Zoom in')}</Button>
    <input type="range" aria-label={t('Timeline playhead')} min={0} max={lastFrame} step={1}
      value={model.playhead.value} disabled={lastFrame === 0} onChange={slide}/>
    <output>{formatSeconds(model.playhead.value / model.rate * 1000)}</output>
    {model.captionCount > 0 && <span>{model.captionCount} {t('Caption cues')}</span>}
  </div>;
}

function widgetRows({ tracks, selected, rate }: Pick<TimelineModel, 'tracks' | 'selected' | 'rate'>): TimelineEditor['editorData'] {
  return tracks.map(track => ({ id: String(track.index), classNames: ['sanaa-lane-' + track.index],
    actions: track.items.map(item => ({
      id: item.key, effectId: item.kind, start: frameValue(item.start, rate), end: frameValue(item.end, rate),
      selected: item.key === selected, movable: item.kind === 'clip', flexible: item.kind === 'clip',
    })).filter(action => action.end > action.start),
  }));
}

function renderAction(action: Parameters<NonNullable<TimelineEditor['getActionRender']>>[0], { model, t }: TimelineViewProps) {
  const item = model.tracks.flatMap(track => track.items).find(item => item.key === action.id);
  if (!item) return null;
  if (item.kind === 'gap') return <span className="timeline-gap">{item.name || t('Gap')}</span>;
  const name = item.name || t('Untitled clip');
  return <button type="button" className="timeline-clip" title={name} aria-pressed={action.id === model.selected}>{name}</button>;
}

function useReleasePoint() {
  const release = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const capture = (event: PointerEvent) => { release.current = { x: event.clientX, y: event.clientY }; };
    window.addEventListener('pointerup', capture, true);
    return () => window.removeEventListener('pointerup', capture, true);
  }, []);
  return release;
}

function rowAt(point: { x: number; y: number }) {
  const row = document.elementsFromPoint(point.x, point.y).find(element => element.classList.contains('timeline-editor-edit-row'));
  const match = row?.className.match(/\bsanaa-lane-(\d+)\b/);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

function widgetHandlers({ model, onIntent, onSeek }: TimelineViewProps, input: {
  scale: number; restore(): void; release: ReturnType<typeof useReleasePoint>;
}): Partial<TimelineEditor> {
  const { release, restore, scale } = input;
  const snap = (value: number, exclude: string) => snapTime(model, value, { radius: scale / scaleWidth * 6, exclude });
  return {
    onActionMoveStart: () => { release.current = null; },
    onActionMoveEnd: ({ action, row, start }) => {
      restore();
      const clip = timelineItem(model, action.id);
      const toTrack = release.current ? rowAt(release.current) ?? Number(row.id) : Number(row.id);
      if (!clip || toTrack === undefined) return;
      const at = snap(start, action.id);
      if (clip.track !== toTrack || compareTime(clip.start, timeFraction(at)) !== 0) onIntent({ kind: 'move', key: clip.key, toTrack, at });
    },
    onActionResizeEnd: ({ action, dir, start, end }) => {
      restore();
      const edge = dir === 'left' ? 'start' : 'end';
      const clip = timelineItem(model, action.id);
      const at = snap(dir === 'left' ? start : end, action.id);
      if (clip && compareTime(clip[edge], timeFraction(at)) !== 0) onIntent({ kind: 'trim', key: clip.key, edge, at });
    },
    onClickAction: event => event.stopPropagation(),
    onClickActionOnly: (_event, { action, time }) => {
      const clip = timelineItem(model, action.id);
      onIntent({ kind: 'select', key: clip?.key });
      if (!clip) onSeek(snapTime(model, time, { radius: 0 }));
    },
    onClickRow: (_event: MouseEvent, { time }) => {
      onIntent({ kind: 'select' });
      onSeek(snapTime(model, time, { radius: 0 }));
    },
  };
}

function handleShortcut(event: KeyboardEvent, { disabled, model, onIntent }: TimelineViewProps) {
  if (disabled || ignoresShortcut(event)) return;
  const key = model.selected;
  const clip = timelineItem(model, key);
  if (!key || !clip) return;
  const intent = shortcutIntent(event.key, { key, model, clip });
  if (!intent) return;
  event.preventDefault();
  onIntent(intent);
}

function ignoresShortcut(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return true;
  return event.target instanceof HTMLElement && !!event.target.closest('input,select,textarea,[contenteditable]');
}

function shortcutIntent(key: string, { key: clip, model, clip: item }: {
  key: string; model: TimelineModel; clip: NonNullable<ReturnType<typeof timelineItem>>;
}): TimelineIntent | undefined {
  const at = model.playhead;
  if (key === 'Delete' || key === 'Backspace') return { kind: 'delete', key: clip, mode: 'gap' };
  if (key.toLowerCase() === 's') return { kind: 'split', key: clip, at };
  if (key.toLowerCase() === 't') {
    const time = timeFraction(at);
    const edge = compareTime(subtractTime(time, item.start), subtractTime(item.end, time)) < 0 ? 'start' : 'end';
    return { kind: 'trim', key: clip, edge, at };
  }
}

function permitDrop(event: DragEvent, { disabled, source }: TimelineViewProps) {
  if (!disabled && source && event.dataTransfer.types.includes(timelineSourceType)) event.preventDefault();
}

function dropSource(event: DragEvent, props: TimelineViewProps, input: { scale: number; scroll: number; timeline: TimelineState | null }) {
  const { model, source, disabled, onIntent } = props;
  if (disabled || !source || event.dataTransfer.getData(timelineSourceType) !== source.assetId) return;
  event.preventDefault();
  const track = rowAt({ x: event.clientX, y: event.clientY });
  const rect = input.timeline?.target?.getBoundingClientRect();
  if (track === undefined || !rect) return;
  const value = (event.clientX - rect.left + input.scroll - startLeft) * input.scale / scaleWidth;
  const at = snapTime(model, value, { radius: input.scale / scaleWidth * 6 });
  onIntent({ kind: 'add', track, at, ...source });
}

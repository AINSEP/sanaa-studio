import type { ChangeEvent, DragEvent } from 'react';
import { compareTime, timeFraction, type Asset } from '@sanaa/contracts';
import { timelineItem } from './model.js';
import { timelineSourceType, type TimelineSource, type TimelineViewProps } from './port.js';

type ControlsProps = Pick<TimelineViewProps, 'model' | 't' | 'disabled' | 'onIntent'>;

export function EditControls({ model, t, disabled, onIntent, undo, redo }: ControlsProps & { undo: boolean; redo: boolean }) {
  const clip = timelineItem(model, model.selected);
  const at = model.playhead;
  const split = () => { if (clip) onIntent({ kind: 'split', key: clip.key, at }); };
  const remove = (mode: 'gap' | 'ripple') => { if (clip) onIntent({ kind: 'delete', key: clip.key, mode }); };
  const position = timeFraction(at);
  const splitEnabled = clip && compareTime(clip.start, position) < 0 && compareTime(position, clip.end) < 0;
  return <div className="timeline-view-toolbar" aria-label={t('Clip and history commands')}>
    <button type="button" disabled={disabled || !undo} onClick={() => onIntent({ kind: 'history', direction: 'undo' })}>{t('Undo')}</button>
    <button type="button" disabled={disabled || !redo} onClick={() => onIntent({ kind: 'history', direction: 'redo' })}>{t('Redo')}</button>
    <button type="button" disabled={disabled || !splitEnabled} onClick={split}>{t('Split at playhead')}</button>
    <button type="button" disabled={disabled || !clip} onClick={() => remove('gap')}>{t('Delete and leave gap')}</button>
    <button type="button" disabled={disabled || !clip} onClick={() => remove('ripple')}>{t('Ripple delete')}</button>
  </div>;
}

export function TrackControls({ model, t, disabled, onIntent, track, onTrack }: ControlsProps & {
  track?: number; onTrack(track: number): void;
}) {
  const changeTrack = (event: ChangeEvent<HTMLSelectElement>) => onTrack(Number(event.currentTarget.value));
  const removeTrack = () => { if (track !== undefined) onIntent({ kind: 'track.remove', track }); };
  const hasVideo = model.tracks.some(lane => lane.kind === 'Video');
  return <div className="timeline-view-toolbar" aria-label={t('Track commands')}>
    <button type="button" disabled={disabled || hasVideo || model.tracks.length >= 24}
      onClick={() => onIntent({ kind: 'track.add', trackKind: 'Video' })}>{t('Add Video track')}</button>
    <button type="button" disabled={disabled || model.tracks.length >= 24}
      onClick={() => onIntent({ kind: 'track.add', trackKind: 'Audio' })}>{t('Add Audio track')}</button>
    <label>{t('Timeline track')}<select value={track ?? ''} disabled={track === undefined} onChange={changeTrack}>
      {model.tracks.map(lane => <option key={lane.index} value={lane.index}>
        {lane.name || t(lane.kind === 'Video' ? 'Video track' : 'Audio track')} · {lane.index + 1}
      </option>)}
    </select></label>
    <button type="button" disabled={disabled || track === undefined} onClick={removeTrack}>{t('Remove track')}</button>
  </div>;
}

export function SourceControls({ t, disabled, media, source, assetId, duration, onAsset, onDuration, add }: {
  t(key: string): string; disabled: boolean; media: Asset[]; source?: TimelineSource;
  assetId: string; duration: string; onAsset(id: string): void; onDuration(value: string): void; add(): void;
}) {
  const choose = (event: ChangeEvent<HTMLSelectElement>) => onAsset(event.currentTarget.value);
  const changeDuration = (event: ChangeEvent<HTMLInputElement>) => onDuration(event.currentTarget.value);
  const drag = (event: DragEvent) => {
    if (!source) return;
    event.dataTransfer.setData(timelineSourceType, source.assetId);
    event.dataTransfer.effectAllowed = 'copy';
  };
  return <div className="timeline-view-toolbar" aria-label={t('Add Library clip')}>
    <label>{t('Library video')}<select value={assetId} onChange={choose}>
      <option value="">{t('Choose a video')}</option>
      {media.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
    </select></label>
    <label>{t('Duration (frames)')}<input type="number" min={1} max={1e12} step={1} value={duration} onChange={changeDuration}/></label>
    <button type="button" disabled={disabled || !source} draggable={!disabled && !!source}
      onDragStart={drag} onClick={add}>{t('Add at playhead')}</button>
    {source && !disabled && <span className="muted">{t('Drag the add button onto a track to place the clip elsewhere.')}</span>}
  </div>;
}

import { useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { framesAtOrBefore, project, projectHistorySummary, timeFraction, type Asset, type Project, type RationalTime } from '@sanaa/contracts';
import { IndexIntro } from '../shared/page-chrome.js';
import { useReadState, type Session } from '../shared/hooks.js';
import { EditControls, SourceControls, TrackControls } from './timeline/TimelineControls.js';
import { routeIntent, selectionAfterEdit } from './timeline/dispatch.js';
import { TimelineView } from './timeline/view.js';
import type { TimelineIntent, TimelineModel } from './timeline/port.js';
import { ReadError } from '../shared/read-error.js';
import type { MenuItem } from '../shell/menus.js';
import { usePageMenu } from '../shell/page-slots.js';

type Props = {
  current: Project; session: Session; model: TimelineModel; media: Asset[];
  onSaved(project: Project, key?: string): void; onSelect(key?: string): void; onSeek(at: RationalTime): void;
};

export function ProjectTimeline(props: Props) {
  const { current, session, media, model, onSeek } = props;
  const t = useT();
  const [pickedTrack, onTrack] = useState(0);
  const track = model.tracks[pickedTrack]?.index ?? model.tracks[0]?.index;
  const [assetId, setAsset] = useState('');
  const [duration, onDuration] = useState('');
  const historyRead = useReadState({ api: session.api, id: 'project.history.list', schema: projectHistorySummary,
    args: JSON.stringify({ id: current.id }), stamp: session.stamp }), history = historyRead.value;
  const { onIntent, busy, blocked } = useTimelineEdits(props);
  const notice = blocked ? t('That timeline edit was skipped. Please try it again.') : busy ? t('Saving timeline edit…') : '';
  const source = clipSource({ assetId, duration, rate: model.rate });
  const onAsset = (id: string) => {
    setAsset(id);
    const ms = media.find(asset => asset.id === id)?.probe.durationMs;
    const frames = ms === undefined ? 0 : framesAtOrBefore(timeFraction({ value: ms, rate: 1000 }), model.rate);
    onDuration(frames > 0 ? String(frames) : '');
  };
  const add = () => {
    if (track !== undefined && source) onIntent({ kind: 'add', track, at: model.playhead, ...source });
  };
  const controls = { model, t, disabled: busy, onIntent };
  const can = { undo: !!history?.undo.length, redo: !!history?.redo.length };
  usePageMenu({ edit: historyMenu({ t, busy, onIntent, ...can }) });
  return <section className="panel project-timeline type-panel" aria-label={t('Timeline')} aria-busy={busy}>
    <div>
      <IndexIntro title="Timeline" detail="Drag clips or their edges to edit. Use the ruler to seek the preview."/>
      <div role="status">{notice && <p>{notice}</p>}</div>
      <ReadError reads={[historyRead]}/>
    </div>
    <EditControls {...controls} {...can}/>
    <TrackControls {...controls} track={track} onTrack={onTrack}/>
    {track !== undefined && <>
      <SourceControls {...{ t, media, assetId, duration, onAsset, onDuration, source, add }} disabled={busy}/>
      <TimelineView {...controls} source={source} onSeek={onSeek}/>
    </>}
  </section>;
}

export function historyMenu({ t, busy, undo, redo, onIntent }: {
  t(key: string): string; busy: boolean; undo: boolean; redo: boolean; onIntent(intent: TimelineIntent): void;
}): MenuItem[] {
  return [
    { id: 'project.undo', label: t('Undo'), run: () => onIntent({ kind: 'history', direction: 'undo' }), disabled: busy || !undo },
    { id: 'project.redo', label: t('Redo'), run: () => onIntent({ kind: 'history', direction: 'redo' }), disabled: busy || !redo },
  ];
}

function clipSource({ assetId, duration, rate }: { assetId: string; duration: string; rate: number }) {
  const value = Number(duration);
  if (!assetId || !Number.isSafeInteger(value) || value < 1 || value > 1e12) return;
  return { assetId, sourceStart: { value: 0, rate }, duration: { value, rate } };
}

export function useTimelineEdits({ session, onSelect, onSaved, onSeek, current, model }: Props) {
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const pending = useRef(false);
  const save = async ({ intent, call }: Extract<ReturnType<typeof routeIntent>, { kind: 'save' }>) => {
    if (pending.current) {
      setBlocked(true);
      return;
    }
    pending.current = true;
    setBlocked(false);
    setBusy(true);
    try {
      const next = project.safeParse(await session.invoke(call.id, call.input)).data;
      if (next) onSaved(next, selectionAfterEdit(intent, model, next));
      else session.refresh();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const onIntent = (intent: TimelineIntent) => {
    const action = routeIntent(intent, current, model);
    if (!action) return;
    if (action.kind === 'select') onSelect(action.key);
    else if (action.kind === 'seek') onSeek(action.at);
    else void save(action);
  };
  return { onIntent, busy, blocked };
}

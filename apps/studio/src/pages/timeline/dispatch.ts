import { compareTime, timeFraction, type Project, type ProjectTimelineEdit, type TimeFraction } from '@sanaa/contracts';
import { timelineItem, timelineModel } from './model.js';
import type { TimelineIntent, TimelineModel } from './port.js';

type TimelineCall = { id: ProjectTimelineEdit | 'project.history.step'; input: Pick<Project, 'id' | 'revision'> & Record<string, unknown> };

export function timelineCall(intent: TimelineIntent, project: Pick<Project, 'id' | 'revision'>, model: TimelineModel): TimelineCall | undefined {
  const location = { id: project.id, revision: project.revision };
  if (intent.kind === 'track.add') return { id: 'project.track.add', input: { ...location, kind: intent.trackKind } };
  if (intent.kind === 'track.remove') return { id: 'project.track.remove', input: { ...location, track: intent.track } };
  if (intent.kind === 'history') return { id: 'project.history.step', input: { ...location, direction: intent.direction } };
  if (intent.kind === 'add') {
    const { kind: _kind, ...clip } = intent;
    return { id: 'project.clip.add', input: { ...location, ...clip } };
  }
  return clipCall(intent, { location, model });
}

function clipCall(intent: Extract<TimelineIntent, { key?: string }> | Extract<TimelineIntent, { kind: 'seek' }>,
  context: { location: Pick<Project, 'id' | 'revision'>; model: TimelineModel }): TimelineCall | undefined {
  if (intent.kind === 'select' || intent.kind === 'seek') return;
  const clip = timelineItem(context.model, intent.key);
  if (!clip) return;
  const { track, item } = clip;
  const input = { ...context.location, track, item };
  switch (intent.kind) {
    case 'move': return { id: 'project.clip.move', input: { ...context.location, from: { track, item }, to: { track: intent.toTrack, at: intent.at } } };
    case 'trim': return { id: 'project.clip.trim', input: { ...input, edge: intent.edge, at: intent.at } };
    case 'split': return { id: 'project.clip.split', input: { ...input, at: intent.at } };
    case 'delete': return { id: 'project.clip.delete', input: { ...input, mode: intent.mode } };
  }
}

export function selectionAfterEdit(intent: TimelineIntent, previous: TimelineModel, next: Project) {
  const moved = destination(intent, previous);
  if (!moved) return;
  const model = timelineModel(next.document, { playhead: previous.playhead });
  return model.tracks[moved.track]?.items.find(item => item.kind === 'clip' && compareTime(item.start, moved.at) === 0)?.key;
}

function destination(intent: TimelineIntent, model: TimelineModel): { track: number; at: TimeFraction } | undefined {
  if (intent.kind === 'add') return { track: intent.track, at: timeFraction(intent.at) };
  if (intent.kind === 'move') return { track: intent.toTrack, at: timeFraction(intent.at) };
  if (intent.kind !== 'trim' && intent.kind !== 'split') return;
  const clip = timelineItem(model, intent.key);
  if (!clip) return;
  return { track: clip.track, at: intent.kind === 'trim' && intent.edge === 'end' ? clip.start : timeFraction(intent.at) };
}

export function routeIntent(intent: TimelineIntent, project: Project, model: TimelineModel) {
  if (intent.kind === 'select' || intent.kind === 'seek') return intent;
  const call = timelineCall(intent, project, model);
  if (call) return { kind: 'save' as const, call, intent };
}

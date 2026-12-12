import type { ReactNode } from 'react';
import type { ProjectTrack, RationalTime, TimeFraction } from '@sanaa/contracts';

export type TimelineItem = {
  key: string; track: number; item: number; kind: 'clip' | 'gap';
  name: string; start: TimeFraction; duration: RationalTime; end: TimeFraction; assetId?: string;
};
export type TimelineLane = {
  index: number; kind: ProjectTrack['kind']; name: string; items: readonly TimelineItem[];
};
export type TimelineModel = {
  tracks: readonly TimelineLane[]; duration: TimeFraction; rate: number;
  selected?: string; playhead: RationalTime; captionCount: number;
};
export type TimelineSource = { assetId: string; sourceStart: RationalTime; duration: RationalTime };
export const timelineSourceType = 'application/x-sanaa-library-video';

export type TimelineIntent =
  | { kind: 'select'; key?: string }
  | { kind: 'seek'; at: RationalTime }
  | ({ kind: 'add'; track: number; at: RationalTime } & TimelineSource)
  | { kind: 'move'; key: string; toTrack: number; at: RationalTime }
  | { kind: 'trim'; key: string; edge: 'start' | 'end'; at: RationalTime }
  | { kind: 'split'; key: string; at: RationalTime }
  | { kind: 'delete'; key: string; mode: 'ripple' | 'gap' }
  | { kind: 'track.add'; trackKind: ProjectTrack['kind'] }
  | { kind: 'track.remove'; track: number }
  | { kind: 'history'; direction: 'undo' | 'redo' };

export type TimelineViewProps = {
  model: TimelineModel; source?: TimelineSource; disabled?: boolean; t(key: string): string;
  onIntent(intent: TimelineIntent): void; onSeek(at: RationalTime): void;
};
export type TimelineView = (props: TimelineViewProps) => ReactNode;

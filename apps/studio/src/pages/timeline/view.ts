import { lazyView } from '../../shared/lazy-view.js';
import type { TimelineView as TimelineViewPort } from './port.js';

export const TimelineView: TimelineViewPort = lazyView(
  'TimelineView',
  () => import('./adapters/xzdarcy/index.js').then(adapter => ({ default: adapter.XzdarcyTimeline })),
  'Loading timeline editor…',
);

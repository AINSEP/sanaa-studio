import { Refusal, type JobRequest, type RenderPlan } from '@sanaa/contracts';

/**
 * Refuses new jobs that no engine can carry out. This is deliberately not part of the schema:
 * stored jobs are parsed with it and must stay readable.
 */
export function checkRequest(request: JobRequest) {
  if (request.operation === 'trim' && request.endMs <= request.startMs) {
    throw new Refusal('invalid_input', 'The trim end must be after its start.');
  }
  if (request.operation === 'render' && negativeTiming(request.plan)) {
    throw new Refusal('invalid_input', 'Render times and durations cannot be negative.');
  }
}

function negativeTiming(plan: RenderPlan) {
  const times = [plan.video, ...plan.audio].flat().flatMap(segment =>
    [segment.start, segment.duration, ...(segment.kind === 'clip' ? [segment.sourceStart] : [])]);
  return [plan.duration, ...times].some(time => time.value < 0);
}

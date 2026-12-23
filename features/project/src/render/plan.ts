import { projectFrameRate, Refusal, renderPlan as schema } from '@sanaa/contracts';
import { readCaptions } from '../caption-service.js';
import type { ProjectRender } from '../ports.js';
import { assertRenderable } from '../timeline/shape.js';
import { audioTracks, sequence } from './sequence.js';

export function renderPlan(input: Parameters<ProjectRender['start']>[0], durations?: ReadonlyMap<string, number>) {
  const { project: { document, id, revision }, preset, burnCaptions } = input;
  assertRenderable(document, durations);
  const fps = projectFrameRate(document);
  const picture = sequence(document.tracks.find(track => track.kind === 'Video')?.items ?? [], fps);
  const sound = audioTracks(document).map(track => sequence(track.items, fps));
  const duration = { rate: fps, value: Math.max(picture.value, ...sound.map(track => track.value)) };
  if (duration.value <= 0) throw new Refusal('invalid_input', 'Add media or a gap before rendering.');
  const video = picture.segments;
  if (video.length === 0) video.push({ kind: 'gap', start: { value: 0, rate: fps }, duration });
  const result = schema.safeParse({ projectId: id, revision, preset, fps, duration, video,
    audio: sound.map(track => track.segments), captions: readCaptions(document), burnCaptions,
    title: document.name, ...input.name !== undefined && { fileName: input.name } });
  if (result.success) return result.data;
  throw new Refusal('invalid_input', 'Check the timeline duration and frame rate (maximum 120 fps).');
}

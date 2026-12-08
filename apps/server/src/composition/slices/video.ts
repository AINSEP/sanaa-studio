import { bindVideo, createVideoRepo, type VideoDeps } from '@sanaa/video';
import type { SqlPort } from '@sanaa/contracts';
export function mountVideo(required: Omit<VideoDeps, 'jobs'> & { sql: SqlPort }) {
  return bindVideo({ jobs: createVideoRepo(required.sql), media: required.media, clock: required.clock, report: required.report });
}

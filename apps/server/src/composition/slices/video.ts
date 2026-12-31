import { bindVideo, type VideoDeps } from '@sanaa/video';
import { createVideoRepo } from '@sanaa/video/sql';
import type { TransactionalSql } from '@sanaa/contracts';
export function mountVideo(required: Omit<VideoDeps, 'jobs'> & { sql: TransactionalSql }) {
  return bindVideo({ transaction: work => required.sql.transaction(work), jobs: createVideoRepo(required.sql), media: required.media, clock: required.clock, report: required.report, recordJob: required.recordJob });
}

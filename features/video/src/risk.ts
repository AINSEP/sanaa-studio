import type { Risk } from '@sanaa/contracts';
export const videoRisk = {
  'media.ffmpeg.status': 'read', 'media.ffmpeg.install': 'write',
  'video.probe': 'write', 'video.poster': 'write', 'video.trim': 'write', 'video.concat': 'write', 'video.transcode': 'write',
  'video.jobs.list': 'read', 'video.job.get': 'read', 'video.job.cancel': 'write',
} satisfies Record<string, Risk>;

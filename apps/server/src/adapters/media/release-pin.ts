import { publishedArchives } from '@sanaa/ffmpeg/releases';

type PublishedRelease = { state: 'published'; url: string; sha256: string };
export type FFmpegRelease = PublishedRelease | { state: 'not-yet-published'; url: string };

const releases: Partial<Record<string, FFmpegRelease>> = Object.fromEntries(
  Object.entries(publishedArchives).map(([target, archive]) => [target, { state: 'published' as const, ...archive }]));

export function releaseFor(target: string): FFmpegRelease | undefined {
  return Object.hasOwn(releases, target) ? releases[target] : undefined;
}

export function hasPinnedArchive(release: FFmpegRelease | undefined): release is PublishedRelease {
  return release?.state === 'published' && /^[a-f0-9]{64}$/.test(release.sha256);
}

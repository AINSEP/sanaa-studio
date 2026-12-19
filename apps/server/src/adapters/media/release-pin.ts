type PublishedRelease = { state: 'published'; url: string; sha256: string };
export type FFmpegRelease = PublishedRelease | { state: 'not-yet-published'; url: string };

const base = 'https://github.com/AINSEP/sanaa-studio/releases/download/ffmpeg-9.1-sanaa.1/ffmpeg-9.1-sanaa.1';
const releases: Partial<Record<string, FFmpegRelease>> = {
  'darwin-arm64': { state: 'not-yet-published', url: base + '-darwin-arm64.tar.gz' },
  'darwin-x64': { state: 'not-yet-published', url: base + '-darwin-x64.tar.gz' },
};

export function releaseFor(target: string): FFmpegRelease | undefined {
  return Object.hasOwn(releases, target) ? releases[target] : undefined;
}

export function hasPinnedArchive(release: FFmpegRelease | undefined): release is PublishedRelease {
  return release?.state === 'published' && /^[a-f0-9]{64}$/.test(release.sha256);
}

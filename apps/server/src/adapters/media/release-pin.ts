type PublishedRelease = { state: 'published'; url: string; sha256: string };
export type FFmpegRelease = PublishedRelease | { state: 'not-yet-published'; url: string };

const base = 'https://github.com/AINSEP/sanaa-studio/releases/download/ffmpeg-9.1-sanaa.1/ffmpeg-9.1-sanaa.1';
const releases: Partial<Record<string, FFmpegRelease>> = {
  'darwin-arm64': { state: 'published', url: base + '-darwin-arm64.tar.gz', sha256: 'eb883d865f75e11925fc1d81043e38474715f61f8f15e7cf76bcaa54d3d4edaf' },
  'darwin-x64': { state: 'published', url: base + '-darwin-x64.tar.gz', sha256: 'b4bf8a3c6b5a945edfd0f0b65061e3796f84a713defbfe9b63043fc868bbb032' },
};

export function releaseFor(target: string): FFmpegRelease | undefined {
  return Object.hasOwn(releases, target) ? releases[target] : undefined;
}

export function hasPinnedArchive(release: FFmpegRelease | undefined): release is PublishedRelease {
  return release?.state === 'published' && /^[a-f0-9]{64}$/.test(release.sha256);
}

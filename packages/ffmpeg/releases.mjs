import descriptor from './package.json' with { type: 'json' };

/**
 * The published FFmpeg release that Studio's installer downloads and the desktop apps bundle. An archive is named here
 * only once it is published; the files of a release named here are never replaced.
 */
const tag = 'ffmpeg-9.1-sanaa.2';
const project = 'https://github.com/AINSEP/sanaa-studio/releases';

/** The page that holds the archives and the exact source of everything in them. */
export const releasePage = project + '/tag/' + tag;

export const releaseAsset = file => project + '/download/' + tag + '/' + file;

const archive = (target, sha256) => ({ url: releaseAsset(tag + '-' + target + '.tar.gz'), sha256 });

export const publishedArchives = {
  'darwin-arm64': archive('darwin-arm64', '8c495f70519bcfe4941351cf4dcf08ef26c3f8f1a637183300a2937fe47d19de'),
  'darwin-x64': archive('darwin-x64', '7f56680ce79a50daa58493dd82de71d453bd6d47600a11550f1266c86a55e41b'),
  'linux-x64': archive('linux-x64', 'c308dee8c181cfcb0c91183ebde1f226ae6d849798679ce9ade05e2f63442893'),
  'win32-x64': archive('win32-x64', '3ed6c113d552d4b8d8b81a69375c450464a9eb8e7dcc1933ee8b10c37d26d612'),
};

/** Metadata for installer guidance, shared with the archive pins used by the installer. */
export const publishedInstaller = {
  tag, version: descriptor.ffmpeg.version, license: descriptor.license,
  archives: publishedArchives,
};

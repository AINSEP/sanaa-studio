/**
 * The published FFmpeg release that Studio's installer downloads and the desktop apps bundle. An archive is named here
 * only once it is published; the files of a release named here are never replaced.
 */
const tag = 'ffmpeg-9.1-sanaa.1';
const project = 'https://github.com/AINSEP/sanaa-studio/releases';

/** The page that holds the archives and the exact source of everything in them. */
export const releasePage = project + '/tag/' + tag;

export const releaseAsset = file => project + '/download/' + tag + '/' + file;

const archive = (target, sha256) => ({ url: releaseAsset(tag + '-' + target + '.tar.gz'), sha256 });

export const publishedArchives = {
  'darwin-arm64': archive('darwin-arm64', 'eb883d865f75e11925fc1d81043e38474715f61f8f15e7cf76bcaa54d3d4edaf'),
  'darwin-x64': archive('darwin-x64', 'b4bf8a3c6b5a945edfd0f0b65061e3796f84a713defbfe9b63043fc868bbb032'),
};

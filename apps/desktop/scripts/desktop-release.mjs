import { readFile, readdir, rm } from 'node:fs/promises';

const manifest = new URL('../package.json', import.meta.url);
const release = new URL('../release/', import.meta.url);

export function checkReleaseTag({ tag, version }) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || tag !== 'desktop-v' + version) {
    throw new Error('The desktop tag must be desktop-v followed by the version in apps/desktop/package.json.');
  }
}

async function releaseFiles() {
  const files = await readdir(release);
  const { platform, arch } = process;
  const mac = platform === 'darwin';
  const signed = process.env.SANAA_MAC_SIGNED === 'true';
  const installer = { darwin: '.dmg', win32: '.exe', linux: '.AppImage' }[platform];
  requireAsset(files, file => file.endsWith(installer));
  if (mac && !signed) {
    const updateFiles = files.filter(file => /\.(?:zip|blockmap|yml)$/.test(file));
    await Promise.all(updateFiles.map(file => rm(new URL(file, release))));
    return;
  }
  const metadata = mac ? 'latest-' + arch + '-mac.yml' : platform === 'linux' ? 'latest-linux.yml' : 'latest.yml';
  requireAsset(files, file => file === metadata);
  if (mac) requireAsset(files, file => file.endsWith('.zip'));
}

function requireAsset(files, matches) {
  if (!files.some(matches)) throw new Error('A required desktop release asset is missing.');
}

if (import.meta.main) {
  const { version } = JSON.parse(await readFile(manifest, 'utf8'));
  checkReleaseTag({ tag: process.env.GITHUB_REF_NAME, version });
  if (process.argv.includes('--assets')) await releaseFiles();
}

import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { soundcraftPage } from './manifest.js';

/** The pinned download of SoundCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/soundcraft/releases/download/v0.21.0/soundcraft-web-0.21.0.zip',
  sha256: 'ab702786b24d2fcfde729825b606500f7ff602bd5c41552599e052a82eadd4e7',
  size: 11_978_345,
  unpackedSize: 31_649_302,
  root: 'soundcraft-web-0.21.0',
  executable: soundcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'soundcraft-web',
  version: soundcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const soundcraftEditor: CraftEditorSite = { ...soundcraftPage, files };

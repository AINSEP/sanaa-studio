import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { filmcraftPage } from './manifest.js';

/** The pinned download of FilmCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/filmcraft/releases/download/v0.21.1/filmcraft-web-0.21.1.zip',
  sha256: '76ac2218397c3a1452dd3b9c7f434be1040820e9d4eff0d6c25f272276200854',
  size: 23_528_275,
  unpackedSize: 70_345_015,
  root: 'filmcraft-web-0.21.1',
  executable: filmcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'filmcraft-web',
  version: filmcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const filmcraftEditor: CraftEditorSite = { ...filmcraftPage, files };

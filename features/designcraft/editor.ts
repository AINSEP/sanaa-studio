import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { designcraftPage } from './manifest.js';

/** The pinned download of DesignCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/designcraft/releases/download/v0.23.0/designcraft-web-0.23.0.zip',
  sha256: '3d00ca5335d5caba4a801e899c62714db619f210a7c3eb3e38bdf6de5a4a1b55',
  size: 51_037_480,
  unpackedSize: 124_570_011,
  root: 'designcraft-web-0.23.0',
  executable: designcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'designcraft-web',
  version: designcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const designcraftEditor: CraftEditorSite = { ...designcraftPage, files };

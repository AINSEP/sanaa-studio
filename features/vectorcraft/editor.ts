import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { vectorcraftPage } from './manifest.js';

/** The pinned download of VectorCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/vectorcraft/releases/download/v0.27.0/vectorcraft-web-0.27.0.zip',
  sha256: '81f4c83d5f81a8db4a306624039a87a02093dea60cdbd9a9368bf2dafefe2c37',
  size: 92_068_028,
  unpackedSize: 249_293_345,
  root: 'vectorcraft-web-0.27.0',
  executable: vectorcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'vectorcraft-web',
  version: vectorcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const vectorcraftEditor: CraftEditorSite = { ...vectorcraftPage, files };

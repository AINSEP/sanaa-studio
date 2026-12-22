import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { photocraftPage } from './manifest.js';

/** The pinned download of PhotoCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/photocraft/releases/download/v0.24.5/photocraft-web-0.24.5.zip',
  sha256: '0d776ca343391a2f2f634332ba0bdb4a82891a7b56e980ef2df6bc9d90025ec8',
  size: 34_949_643,
  unpackedSize: 35_263_565,
  root: 'photocraft-web-0.24.5',
  executable: photocraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'photocraft-web',
  version: photocraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const photocraftEditor: CraftEditorSite = { ...photocraftPage, files };

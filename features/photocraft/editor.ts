import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { photocraftPage } from './manifest.js';

/** The pinned download of PhotoCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/photocraft/releases/download/v0.24.6/photocraft-web-0.24.6.zip',
  sha256: '70021a1f6c209a2aed6f408faa65baafe6c84981c2ad9200513ebeefaa9348d8',
  size: 34_975_205,
  unpackedSize: 35_289_270,
  root: 'photocraft-web-0.24.6',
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

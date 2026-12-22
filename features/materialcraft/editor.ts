import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { materialcraftPage } from './manifest.js';

/** The pinned download of MaterialCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/materialcraft/releases/download/v0.5.0/materialcraft-web-0.5.0.zip',
  sha256: 'fe7f3c7295f7ab709702c5c8f23beee7b68eafdf06e73d55208fc29d7fa57120',
  size: 30_465_277,
  unpackedSize: 30_777_817,
  root: 'materialcraft-web-0.5.0',
  executable: materialcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'materialcraft-web',
  version: materialcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const materialcraftEditor: CraftEditorSite = { ...materialcraftPage, files };

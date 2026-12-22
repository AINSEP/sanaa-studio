import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { figcraftPage } from './manifest.js';

/** The pinned download of FigCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/figcraft/releases/download/v0.21.0/figcraft-web-0.21.0.zip',
  sha256: 'd67f3efca648206a0c986edb2a23f1fecb8cab4ec7539682abadf1acdad20be9',
  size: 14_905_529,
  unpackedSize: 15_239_565,
  root: 'figcraft-web-0.21.0',
  executable: figcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'figcraft-web',
  version: figcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const figcraftEditor: CraftEditorSite = { ...figcraftPage, files };

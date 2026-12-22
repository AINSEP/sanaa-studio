import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { deckcraftPage } from './manifest.js';

/** The pinned download of DeckCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/deckcraft/releases/download/v0.20.0/deckcraft-web-0.20.0.zip',
  sha256: '43df09982a8472b7abf3519b9018c049f3b5024e77f7983ed7fd9644860e0551',
  size: 14_201_850,
  unpackedSize: 38_893_336,
  root: 'deckcraft-web-0.20.0',
  executable: deckcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'deckcraft-web',
  version: deckcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const deckcraftEditor: CraftEditorSite = { ...deckcraftPage, files };

import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { pdfcraftPage } from './manifest.js';

/** The pinned download of PdfCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/pdfcraft/releases/download/v0.23.2/pdfcraft-web-0.23.2.zip',
  sha256: 'b5e754838b000e4ad1633cfe9f73b268a3a1dc905ffcfbfdbadd530c9358dedb',
  size: 49_477_450,
  unpackedSize: 132_668_647,
  root: 'pdfcraft-web-0.23.2',
  executable: pdfcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'pdfcraft-web',
  version: pdfcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const pdfcraftEditor: CraftEditorSite = { ...pdfcraftPage, files };

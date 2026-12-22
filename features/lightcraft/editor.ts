import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { lightcraftPage } from './manifest.js';

/** The pinned download of LightCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.23.0/lightcraft-web-0.23.0.zip',
  sha256: 'faacfa9880e271130ddb2fa7f732a0fa5c9a10ce9cabe1b9aa8b193b4e60ed27',
  size: 92_318_476,
  unpackedSize: 131_846_676,
  root: 'lightcraft-web-0.23.0',
  executable: lightcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'lightcraft-web',
  version: lightcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const lightcraftEditor: CraftEditorSite = { ...lightcraftPage, files };

import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { lightcraftPage } from './manifest.js';

/** The pinned download of LightCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.24.0/lightcraft-web-0.24.0.zip',
  sha256: '5aba29711eba34e103ff8d3f86ed3a41538b525bfc135b3bc208e57f0319a57c',
  size: 102_097_820,
  unpackedSize: 144_955_030,
  root: 'lightcraft-web-0.24.0',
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

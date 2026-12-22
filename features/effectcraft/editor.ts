import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { effectcraftPage } from './manifest.js';

/** The pinned download of EffectCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/effectcraft/releases/download/v0.27.0/effectcraft-web-0.27.0.zip',
  sha256: '1ab5e26e1aee316f7bb7e8a2cdadcdec8cbf7f2d6f1f1f273c57b89e9d1b2cce',
  size: 33_088_501,
  unpackedSize: 106_590_159,
  root: 'effectcraft-web-0.27.0',
  executable: effectcraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'effectcraft-web',
  version: effectcraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const effectcraftEditor: CraftEditorSite = { ...effectcraftPage, files };

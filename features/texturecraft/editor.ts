import type { CraftEditorSite, CraftRelease, EngineBuild } from '@sanaa/contracts';
import { texturecraftPage } from './manifest.js';

/** The pinned download of TextureCraft's own web build. */
const web: EngineBuild = {
  url: 'https://github.com/storytold/texturecraft/releases/download/v0.7.4/texturecraft-web-0.7.4.zip',
  sha256: 'a3e9927b5a2dd6300a9a847c2fddf391c42ce369cb29d1bd953a4c3f77eb7d58',
  size: 11_741_320,
  unpackedSize: 12_331_189,
  root: 'texturecraft-web-0.7.4',
  executable: texturecraftPage.entry,
};

/** The same files run on every computer; the engine decides which computers the module supports. */
const files: CraftRelease = {
  id: 'texturecraft-web',
  version: texturecraftPage.version,
  kind: 'files',
  artifacts: { 'darwin-arm64': web, 'darwin-x64': web, 'linux-arm64': web, 'linux-x64': web, 'win32-arm64': web, 'win32-x64': web },
};

export const texturecraftEditor: CraftEditorSite = { ...texturecraftPage, files };

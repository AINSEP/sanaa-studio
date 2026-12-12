import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** Pinned upstream archive. The unpacked size is the sum of every file in its top folder. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/deckcraft/releases/download/v0.20.0/deckcraft-cli-0.20.0-macos-universal.zip',
  size: 96_301_900,
  sha256: 'bf4bbf5e44cc6f764c6ef8b6c1aad1479e7ea10871177b0aee752aeeec567dc0',
  unpackedSize: 193_776_227,
  root: 'deckcraft-cli-0.20.0-macos-universal',
  executable: 'deckcraft-cli',
};

export const deckcraftEngineArtifact: EngineArtifact = {
  id: 'deckcraft',
  version: '0.20.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

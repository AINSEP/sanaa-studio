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

const linux: EngineBuild = {
  url: 'https://github.com/storytold/deckcraft/releases/download/v0.20.0/deckcraft-0.20.0-linux-x86_64.tar.gz',
  sha256: '3ba276cb994b598aa20dfc3d32aaa39a025deeac59aeaba2c55c120b07d920c8',
  size: 111_511_787,
  unpackedSize: 229_255_266,
  root: 'deckcraft-0.20.0-linux-x86_64',
  executable: 'bin/deckcraft-cli',
};

export const deckcraftEngineArtifact: EngineArtifact = {
  id: 'deckcraft',
  version: '0.20.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

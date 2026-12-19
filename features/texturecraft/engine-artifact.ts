import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

const macos: EngineBuild = {
  url: 'https://github.com/storytold/texturecraft/releases/download/v0.7.3/texturecraft-cli-0.7.3-macos-universal.zip',
  sha256: 'cd4c28da16e2b053eba2c0f7366bda4f060d00bf0d6fd7f5ace961f8339b7e42',
  size: 28_866_820,
  unpackedSize: 76_113_029,
  root: 'texturecraft-cli-0.7.3-macos-universal',
  executable: 'texturecraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/texturecraft/releases/download/v0.7.3/texturecraft-0.7.3-linux-x86_64.tar.gz',
  sha256: 'f60e0afed85e8a9a8eac5d8f880f1e0762c04ea36733cc2bd65ff2beac1e2d4e',
  size: 71_245_679,
  unpackedSize: 151_052_198,
  root: 'texturecraft-0.7.3-linux-x86_64',
  executable: 'bin/texturecraft-cli',
};

/** The pinned, separately installed upstream program. Sanaa offers the macOS universal CLI. */
export const texturecraftEngineArtifact: EngineArtifact = {
  id: 'texturecraft',
  version: '0.7.3',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

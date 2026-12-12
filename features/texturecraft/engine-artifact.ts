import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

const macos: EngineBuild = {
  url: 'https://github.com/storytold/texturecraft/releases/download/v0.7.3/texturecraft-cli-0.7.3-macos-universal.zip',
  sha256: 'cd4c28da16e2b053eba2c0f7366bda4f060d00bf0d6fd7f5ace961f8339b7e42',
  size: 28_866_820,
  unpackedSize: 76_113_029,
  root: 'texturecraft-cli-0.7.3-macos-universal',
  executable: 'texturecraft-cli',
};

/** The pinned, separately installed upstream program. Sanaa offers the macOS universal CLI. */
export const texturecraftEngineArtifact: EngineArtifact = {
  id: 'texturecraft',
  version: '0.7.3',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

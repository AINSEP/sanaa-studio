import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

const macos: EngineBuild = {
  url: 'https://github.com/storytold/texturecraft/releases/download/v0.7.4/texturecraft-cli-0.7.4-macos-universal.zip',
  sha256: 'b2cfaf5bab0a61dc567dc21af169e9972ceb2a5047c5408ed6cc4cbe0df96a32',
  size: 28_923_016,
  unpackedSize: 76_221_469,
  root: 'texturecraft-cli-0.7.4-macos-universal',
  executable: 'texturecraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/texturecraft/releases/download/v0.7.4/texturecraft-0.7.4-linux-x86_64.tar.gz',
  sha256: '7a7c7bfdb5acd432bf98ef8059b958700e5aa5fa6860a226ac2902127f46c332',
  size: 71_486_672,
  unpackedSize: 151_550_894,
  root: 'texturecraft-0.7.4-linux-x86_64',
  executable: 'bin/texturecraft-cli',
};

/** The pinned, separately installed upstream program. Sanaa offers the macOS universal CLI. */
export const texturecraftEngineArtifact: EngineArtifact = {
  id: 'texturecraft',
  version: '0.7.4',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

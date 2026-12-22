import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** The macOS universal CLI release, verified against the published SHA-256 and measured from the zip. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/designcraft/releases/download/v0.23.0/designcraft-cli-0.23.0-macos-universal.zip',
  size: 148_782_449,
  sha256: 'c8ebd8a51514d32f5947359c9b7acd9d00832525d7448b7ecedddab7d009cabf',
  unpackedSize: 294_056_630,
  root: 'designcraft-cli-0.23.0-macos-universal',
  executable: 'designcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/designcraft/releases/download/v0.23.0/designcraft-0.23.0-linux-x86_64.tar.gz',
  sha256: '571fbaac477cabaf8f4d65a9a03e00d14fd355dbaccbd54107c9c56ded4f5c14',
  size: 184_352_965,
  unpackedSize: 383_152_947,
  root: 'designcraft-0.23.0-linux-x86_64',
  executable: 'bin/designcraft-cli',
};

export const designcraftEngineArtifact: EngineArtifact = {
  id: 'designcraft',
  version: '0.23.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

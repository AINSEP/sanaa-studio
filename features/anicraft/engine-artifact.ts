import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** The verified upstream zip for both macOS architectures. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/anicraft/releases/download/v0.3.0/anicraft-cli-0.3.0-macos-universal.zip',
  sha256: '98cad0029ea455448c737bcefa0abac257dd8728fb25147d349a2af52e688607',
  size: 24_326_370,
  unpackedSize: 58_944_773,
  root: 'anicraft-cli-0.3.0-macos-universal',
  executable: 'anicraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/anicraft/releases/download/v0.3.0/anicraft-0.3.0-linux-x86_64.tar.gz',
  sha256: 'c83b78c1293bf37920aefe8bdca4443cf1d53fec450499872fc7fe5243eb114d',
  size: 35_773_176,
  unpackedSize: 84_483_556,
  root: 'anicraft-0.3.0-linux-x86_64',
  executable: 'bin/anicraft-cli',
};

export const anicraftEngineArtifact: EngineArtifact = {
  id: 'anicraft',
  version: '0.3.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

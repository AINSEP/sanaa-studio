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

export const anicraftEngineArtifact: EngineArtifact = {
  id: 'anicraft',
  version: '0.3.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

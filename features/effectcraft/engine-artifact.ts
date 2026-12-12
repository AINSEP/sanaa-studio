import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

const macos: EngineBuild = {
  url: 'https://github.com/storytold/effectcraft/releases/download/v0.26.0/effectcraft-cli-0.26.0-macos-universal.zip',
  sha256: '07bab56824ada3801cefee396beb901b275196fcbe9da80dc967744dc1703a90',
  size: 97_277_056,
  unpackedSize: 245_116_442,
  root: 'effectcraft-cli-0.26.0-macos-universal',
  executable: 'effectcraft-cli',
};

export const effectcraftEngineArtifact: EngineArtifact = {
  id: 'effectcraft',
  version: '0.26.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

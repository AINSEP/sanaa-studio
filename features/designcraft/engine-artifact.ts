import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** The macOS universal CLI release, verified against the published SHA-256 and measured from the zip. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/designcraft/releases/download/v0.22.0/designcraft-cli-0.22.0-macos-universal.zip',
  size: 124_500_957,
  sha256: 'f960151bfabac87b6aa413a7ebe92722127db3c9ce2d02b2b6353627ef0e5680',
  unpackedSize: 246_810_585,
  root: 'designcraft-cli-0.22.0-macos-universal',
  executable: 'designcraft-cli',
};

export const designcraftEngineArtifact: EngineArtifact = {
  id: 'designcraft',
  version: '0.22.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

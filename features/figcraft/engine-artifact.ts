import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** Verified against the v0.20.0 release archive and SHA256SUMS.txt. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/figcraft/releases/download/v0.20.0/figcraft-cli-0.20.0-macos-universal.zip',
  size: 106_934_503,
  sha256: '18afa7cce8e246f7c4e243cb190f4238d6cf29cb74e49a9e9dde4afad6e589bd',
  unpackedSize: 241_412_168,
  root: 'figcraft-cli-0.20.0-macos-universal',
  executable: 'figcraft-cli',
};

export const figcraftEngineArtifact: EngineArtifact = {
  id: 'figcraft',
  version: '0.20.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

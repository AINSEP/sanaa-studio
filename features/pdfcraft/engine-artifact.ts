import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** The verified macOS universal CLI ZIP. Preserve its license files and their directory structure. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/pdfcraft/releases/download/v0.23.2/pdfcraft-cli-0.23.2-macos-universal.zip',
  size: 103_536_584,
  sha256: 'f071830bfe1db6511787296131abba08a6ba450a1871da2c10fe7b6377141bf4',
  unpackedSize: 215_107_925,
  root: 'pdfcraft-cli-0.23.2-macos-universal',
  executable: 'pdfcraft-cli',
};

export const pdfcraftEngineArtifact: EngineArtifact = {
  id: 'pdfcraft',
  version: '0.23.2',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

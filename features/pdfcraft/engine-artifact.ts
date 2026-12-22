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

const linux: EngineBuild = {
  url: 'https://github.com/storytold/pdfcraft/releases/download/v0.23.2/pdfcraft-0.23.2-linux-x86_64.tar.gz',
  sha256: '82285d45bd9ca450ac4531328d45bb25f1a6063ce9a8ef3e80ca76578ea4857e',
  size: 162_220_055,
  unpackedSize: 352_668_571,
  root: 'pdfcraft-0.23.2-linux-x86_64',
  executable: 'bin/pdfcraft-cli',
};

export const pdfcraftEngineArtifact: EngineArtifact = {
  id: 'pdfcraft',
  version: '0.23.2',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

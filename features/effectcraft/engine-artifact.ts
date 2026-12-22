import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

const macos: EngineBuild = {
  url: 'https://github.com/storytold/effectcraft/releases/download/v0.27.0/effectcraft-cli-0.27.0-macos-universal.zip',
  sha256: 'b09123f6c7e2e2a1fcc43ce07b43ea93b2a79948e531b61f0f531d587a1c49d6',
  size: 112_780_322,
  unpackedSize: 281_199_404,
  root: 'effectcraft-cli-0.27.0-macos-universal',
  executable: 'effectcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/effectcraft/releases/download/v0.27.0/effectcraft-0.27.0-linux-x86_64.tar.gz',
  sha256: 'dc9374a70cc151a4a00ceea2dbfa0e90181c6fa89d74d111890794a62c0cb285',
  size: 116_699_556,
  unpackedSize: 279_739_457,
  root: 'effectcraft-0.27.0-linux-x86_64',
  executable: 'bin/effectcraft-cli',
};

export const effectcraftEngineArtifact: EngineArtifact = {
  id: 'effectcraft',
  version: '0.27.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

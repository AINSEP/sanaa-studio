import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

const macos: EngineBuild = {
  url: 'https://github.com/storytold/filmcraft/releases/download/v0.21.1/filmcraft-cli-0.21.1-macos-universal.zip',
  size: 103_238_382,
  sha256: '97580c16a9ec5f45ca2748fd5d59d689317f947a4776b17a7e236401db877b75',
  unpackedSize: 194_177_651,
  root: 'filmcraft-cli-0.21.1-macos-universal',
  executable: 'filmcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/filmcraft/releases/download/v0.21.1/filmcraft-0.21.1-linux-x86_64.tar.gz',
  sha256: '899e882e0b09ecbb7f3903b3babc61e774fb9c517074e3f0c47afb1b91b9a172',
  size: 121_412_589,
  unpackedSize: 234_118_760,
  root: 'filmcraft-0.21.1-linux-x86_64',
  executable: 'bin/filmcraft-cli',
};

export const filmcraftEngineArtifact: EngineArtifact = {
  id: 'filmcraft',
  version: '0.21.1',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

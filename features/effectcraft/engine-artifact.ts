import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

const macos: EngineBuild = {
  url: 'https://github.com/storytold/effectcraft/releases/download/v0.26.0/effectcraft-cli-0.26.0-macos-universal.zip',
  sha256: '07bab56824ada3801cefee396beb901b275196fcbe9da80dc967744dc1703a90',
  size: 97_277_056,
  unpackedSize: 245_116_442,
  root: 'effectcraft-cli-0.26.0-macos-universal',
  executable: 'effectcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/effectcraft/releases/download/v0.26.0/effectcraft-0.26.0-linux-x86_64.tar.gz',
  sha256: 'd176035efd5abb0a8b55e387504aa9cf71d00b4fbd562d20f68fadf6fec73757',
  size: 101_442_529,
  unpackedSize: 247_626_415,
  root: 'effectcraft-0.26.0-linux-x86_64',
  executable: 'bin/effectcraft-cli',
};

export const effectcraftEngineArtifact: EngineArtifact = {
  id: 'effectcraft',
  version: '0.26.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

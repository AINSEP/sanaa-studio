import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** The upstream CLI zip, with the unpacked size measured across all files in its single top folder. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.22.0/lightcraft-cli-0.22.0-macos-universal.zip',
  size: 131_905_735,
  sha256: 'ebe8f7f8f8e552d95cb46a5c698c4841e6028430882b5c30f2efed01ea4d6fb0',
  unpackedSize: 302_684_831,
  root: 'lightcraft-cli-0.22.0-macos-universal',
  executable: 'lightcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.22.0/lightcraft-0.22.0-linux-x86_64.tar.gz',
  sha256: '103b3178047be768d29f88616308604a3474c305575bd42f922103939f15246c',
  size: 132_750_801,
  unpackedSize: 277_313_994,
  root: 'lightcraft-0.22.0-linux-x86_64',
  executable: 'bin/lightcraft-cli',
};

export const lightcraftEngineArtifact: EngineArtifact = {
  id: 'lightcraft',
  version: '0.22.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

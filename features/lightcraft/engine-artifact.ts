import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** The upstream CLI zip, with the unpacked size measured across all files in its single top folder. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.24.0/lightcraft-cli-0.24.0-macos-universal.zip',
  size: 177_166_072,
  sha256: '86146f61052007796b433d8e8e06a5de44379bbfa70c9699af7afe283fcfad53',
  unpackedSize: 462_638_763,
  root: 'lightcraft-cli-0.24.0-macos-universal',
  executable: 'lightcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.24.0/lightcraft-0.24.0-linux-x86_64.tar.gz',
  sha256: 'd350154b80d9f28b03f3f7df3d3d252c425a5934005fcee23aed6d1609739f87',
  size: 174_132_499,
  unpackedSize: 384_520_905,
  root: 'lightcraft-0.24.0-linux-x86_64',
  executable: 'bin/lightcraft-cli',
};

export const lightcraftEngineArtifact: EngineArtifact = {
  id: 'lightcraft',
  version: '0.24.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

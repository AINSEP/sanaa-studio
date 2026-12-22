import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** The upstream CLI zip, with the unpacked size measured across all files in its single top folder. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.23.0/lightcraft-cli-0.23.0-macos-universal.zip',
  size: 162_925_845,
  sha256: 'bfbc70891314a1f6486d23c1e2f0264d3b6b294cd0531041be4097fadc76b0ba',
  unpackedSize: 434_919_441,
  root: 'lightcraft-cli-0.23.0-macos-universal',
  executable: 'lightcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/lightcraft/releases/download/v0.23.0/lightcraft-0.23.0-linux-x86_64.tar.gz',
  sha256: '228e148d98f8efc39ff762b5266d44aea65a302778018f871b617c5ce017f16b',
  size: 160_568_586,
  unpackedSize: 359_387_940,
  root: 'lightcraft-0.23.0-linux-x86_64',
  executable: 'bin/lightcraft-cli',
};

export const lightcraftEngineArtifact: EngineArtifact = {
  id: 'lightcraft',
  version: '0.23.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

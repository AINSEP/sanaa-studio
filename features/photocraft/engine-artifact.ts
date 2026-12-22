import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/**
 * The upstream macOS universal release of `photocraft-cli` 0.24.6, pinned by size and SHA-256 (checked against the
 * release's signed SHA256SUMS.txt). The zip has one top folder holding the program and its license notices; Sanaa
 * places that folder's contents in `engines/photocraft/0.24.6/`, where the adapter looks for the program.
 */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/photocraft/releases/download/v0.24.6/photocraft-cli-0.24.6-macos-universal.zip',
  sha256: '5550efeeae6c8998746de67816a5ad5d350a0ac9db20456f6da773810fbf530a',
  size: 142_933_916,
  unpackedSize: 274_608_131,
  root: 'photocraft-cli-0.24.6-macos-universal',
  executable: 'photocraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/photocraft/releases/download/v0.24.6/photocraft-0.24.6-linux-x86_64.tar.gz',
  sha256: 'b4fe2594df1481a3c24348ecfaab2611e8594f757373b70975f5802635a27859',
  size: 208_252_657,
  unpackedSize: 445_645_372,
  root: 'photocraft-0.24.6-linux-x86_64',
  executable: 'bin/photocraft-cli',
};

/** Plain data: the PhotoCraft engine the Modules tab can download. */
export const photocraftEngineArtifact: EngineArtifact = {
  id: 'photocraft',
  version: '0.24.6',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

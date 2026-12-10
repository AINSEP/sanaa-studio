import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/**
 * The upstream macOS universal release of `photocraft-cli` 0.24.5, pinned by size and SHA-256 (checked against the
 * release's signed SHA256SUMS.txt). The zip has one top folder holding the program and its license notices; Sanaa
 * places that folder's contents in `engines/photocraft/0.24.5/`, where the adapter looks for the program.
 */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/photocraft/releases/download/v0.24.5/photocraft-cli-0.24.5-macos-universal.zip',
  sha256: '4ebfc73fd60bdfdb44bc685a1f25625ff419ef4879da621a2c5ba802eae2ea9b',
  size: 142_914_867,
  unpackedSize: 274_555_514,
  root: 'photocraft-cli-0.24.5-macos-universal',
  executable: 'photocraft-cli',
};

/** Plain data: the PhotoCraft engine the Modules tab can download. Linux and Windows have no build yet. */
export const photocraftEngineArtifact: EngineArtifact = {
  id: 'photocraft',
  version: '0.24.5',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** Upstream universal CLI zip, measured after checking its SHA-256 against the release's SHA256SUMS.txt. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/soundcraft/releases/download/v0.21.0/soundcraft-cli-0.21.0-macos-universal.zip',
  sha256: '8f765ae92917254b5231d75e89acf903f7258f23d1604305385fbe93efcdb6a7',
  size: 9_862_432,
  unpackedSize: 25_484_845,
  root: 'soundcraft-cli-0.21.0-macos-universal',
  executable: 'soundcraft-cli',
};

export const soundcraftEngineArtifact: EngineArtifact = {
  id: 'soundcraft',
  version: '0.21.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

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

const linux: EngineBuild = {
  url: 'https://github.com/storytold/soundcraft/releases/download/v0.21.0/soundcraft-0.21.0-linux-x86_64.tar.gz',
  sha256: '865c004305f8704fc5568b94a28db6f6ce5c2809a0a3ce34a02f62c07fdacf98',
  size: 29_552_527,
  unpackedSize: 72_020_564,
  root: 'soundcraft-0.21.0-linux-x86_64',
  executable: 'bin/soundcraft-cli',
};

export const soundcraftEngineArtifact: EngineArtifact = {
  id: 'soundcraft',
  version: '0.21.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

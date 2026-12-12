import type { CraftRelease, EngineArtifact, EngineBuild } from '@sanaa/contracts';
import notices from './release-notices.json' with { type: 'json' };

/** The upstream CLI zip, verified against the release checksums and measured from the archive. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/vectorcraft/releases/download/v0.25.3/vectorcraft-cli-0.25.3-macos-universal.zip',
  sha256: 'b5ade5891b24b27aed8a4f854d8a06fe95c24c2031d334a6e579f82bd0fc3631',
  size: 177_859_228,
  unpackedSize: 364_240_141,
  root: 'vectorcraft-cli-0.25.3-macos-universal',
  executable: 'vectorcraft-cli',
};

export const vectorcraftEngineArtifact: EngineArtifact = {
  id: 'vectorcraft',
  version: '0.25.3',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

export const vectorcraftRelease: CraftRelease = { ...vectorcraftEngineArtifact, sandbox: 'staging-only', notices };

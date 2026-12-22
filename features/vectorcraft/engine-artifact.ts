import type { CraftRelease, EngineArtifact, EngineBuild } from '@sanaa/contracts';
import notices from './release-notices.json' with { type: 'json' };

/** The upstream CLI zip, verified against the release checksums and measured from the archive. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/vectorcraft/releases/download/v0.27.0/vectorcraft-cli-0.27.0-macos-universal.zip',
  sha256: 'b9ec8f70eeb06ce7f3cab01f6018d52cab72d0b0c2f3839ab284138ab82b3329',
  size: 175_116_377,
  unpackedSize: 428_875_562,
  root: 'vectorcraft-cli-0.27.0-macos-universal',
  executable: 'vectorcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/vectorcraft/releases/download/v0.27.0/vectorcraft-0.27.0-linux-x86_64.tar.gz',
  sha256: '1d1beaa36fb701c503a2b4973bd9d9a402f355779b6b688e3755a8483a2e18f7',
  size: 257_403_200,
  unpackedSize: 620_745_339,
  root: 'vectorcraft-0.27.0-linux-x86_64',
  executable: 'bin/vectorcraft-cli',
};

export const vectorcraftEngineArtifact: EngineArtifact = {
  id: 'vectorcraft',
  version: '0.27.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

/** The Linux release alone unpacks to 621 MB, over the installer's usual 512 MiB. */
export const vectorcraftRelease: CraftRelease = {
  ...vectorcraftEngineArtifact, sandbox: 'staging-only', notices, limits: { unpackedBytes: 768 * 1024 * 1024 },
};

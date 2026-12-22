import type { EngineArtifact, EngineBuild } from '@sanaa/contracts';

/** Verified against the v0.21.0 release archive and SHA256SUMS.txt. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/figcraft/releases/download/v0.21.0/figcraft-cli-0.21.0-macos-universal.zip',
  size: 122_560_796,
  sha256: 'e07575ec28a6d822f2233983c6024c3457c151a453e27b486255443e1289a21f',
  unpackedSize: 276_431_081,
  root: 'figcraft-cli-0.21.0-macos-universal',
  executable: 'figcraft-cli',
};

const linux: EngineBuild = {
  url: 'https://github.com/storytold/figcraft/releases/download/v0.21.0/figcraft-0.21.0-linux-x86_64.tar.gz',
  sha256: '89efe1ee3cfdd1db99afe319428045041509a1dec1e64addcdd3e06662e567b7',
  size: 144_344_396,
  unpackedSize: 315_339_822,
  root: 'figcraft-0.21.0-linux-x86_64',
  executable: 'bin/figcraft-cli',
};

export const figcraftEngineArtifact: EngineArtifact = {
  id: 'figcraft',
  version: '0.21.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos, 'linux-x64': linux },
};

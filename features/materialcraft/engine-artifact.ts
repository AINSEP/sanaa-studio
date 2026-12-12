import type { CraftRelease, EngineArtifact, EngineBuild } from '@sanaa/contracts';
import notices from './release-notices.json' with { type: 'json' };

/** The verified macOS CLI zip contains the executable and notices in one folder. */
const macos: EngineBuild = {
  url: 'https://github.com/storytold/materialcraft/releases/download/v0.5.0/materialcraft-cli-0.5.0-macos-universal.zip',
  sha256: '8eb943f46ea2b32de7a54a8579f54fce3b4257cb09fc3c99fb34d786a9b75d0c',
  size: 58_554_220,
  unpackedSize: 89_768_975,
  root: 'materialcraft-cli-0.5.0-macos-universal',
  executable: 'materialcraft-cli',
};

export const materialcraftEngineArtifact: EngineArtifact = {
  id: 'materialcraft',
  version: '0.5.0',
  artifacts: { 'darwin-arm64': macos, 'darwin-x64': macos },
};

export const materialcraftRelease: CraftRelease = { ...materialcraftEngineArtifact, sandbox: 'staging-only', notices, versionOutput: 'build-suffix' };

import type { HeadlessProtocol } from '../craft/headless.js';
import type { CraftRelease } from '@sanaa/contracts';
import type { DiscoveryDescriptor } from '../craft/discovery.js';

export const photoBudgetMessages = {
  memory: 'This PhotoCraft task needed more memory than Sanaa allows for one job, so it was stopped. Try a smaller image or fewer steps.',
  disk: 'This PhotoCraft task needed more disk space than Sanaa allows for one job, so it was stopped. Try a smaller image or fewer steps.',
};

export function photoDiscovery(release: CraftRelease): DiscoveryDescriptor {
  const version = release.version;
  return {
    release, label: 'PhotoCraft', executable: 'photocraft-cli', versionStdout: 4096,
    acceptsVersion(reported) {
      const [major, minor, patch = 0] = reported.split('.').map(Number);
      return major === 0 && minor === 24 && patch >= 5 ? [major, minor, patch].join('.') : undefined;
    },
    messages: {
      override: 'SANAA_PHOTOCRAFT_PATH must be an absolute path to photocraft-cli. Fix it and restart Sanaa.',
      missing: 'PhotoCraft\'s engine is not installed. The owner can install it from the Modules tab, or put photocraft-cli ' + version
        + ' in Sanaa\'s data folder under engines/photocraft/' + version + '/, or set SANAA_PHOTOCRAFT_PATH to its absolute path.',
      overrideMissing: 'No PhotoCraft program was found at SANAA_PHOTOCRAFT_PATH. Fix the path and restart Sanaa.',
      notFile: 'The PhotoCraft path is not a file. Point it at photocraft-cli ' + version + '.',
      notExecutable: 'The PhotoCraft program is not executable. Allow it to run, then try again.',
      launch: 'PhotoCraft did not run. Reinstall photocraft-cli ' + version + '.',
      noVersion: 'This PhotoCraft program did not report a version. Install photocraft-cli ' + version + '.',
      unsupported: found => 'PhotoCraft ' + found + ' is not supported. Install photocraft-cli ' + version + '.',
      versionRun: { timeout: 'PhotoCraft did not start in time.', overflow: 'PhotoCraft printed an unexpected version.', refused: 'PhotoCraft did not report its version.' },
    },
  };
}

export const photoProtocol = {
  label: 'PhotoCraft', serverName: 'photocraft',
  args: ({ input, output }) => ['mcp', '--headless', '--no-gpu', '--automation-read-root', input, '--automation-write-root', output],
  messages: {
    timeout: 'PhotoCraft took too long to run these commands. Try fewer steps or a smaller image.',
    overflow: 'PhotoCraft printed more output than expected for these commands.',
    refused: 'PhotoCraft stopped.',
  },
  catalog: { name: 'command_list', arguments: { compact: false } },
} satisfies HeadlessProtocol;

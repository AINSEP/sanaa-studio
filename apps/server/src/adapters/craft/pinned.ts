import { Refusal, type CraftRelease } from '@sanaa/contracts';
import { releaseVersionOutput } from './version.js';
import type { DiscoveryDescriptor } from './discovery.js';
import type { HeadlessProtocol } from './headless.js';

export function pinnedProgram(release: CraftRelease, label: string): DiscoveryDescriptor {
  const executable = release.id + '-cli';
  const variable = 'SANAA_' + release.id.toUpperCase() + '_PATH';
  return {
    release, label, executable, versionStdout: 4096,
    acceptsVersion: found => found === release.version ? found : undefined,
    messages: {
      override: variable + ' must be an absolute path to ' + executable + '.',
      missing: label + ' is not installed. Install it from the Modules tab.',
      overrideMissing: 'No program was found at ' + variable + '. Fix the path and restart Sanaa.',
      notFile: variable + ' must point to a program file.',
      notExecutable: 'The ' + label + ' program is not executable.',
      launch: label + ' did not run. Reinstall ' + executable + ' ' + release.version + '.',
      unsupported: found => label + ' ' + found + ' is unsupported. Install version ' + release.version + '.',
      versionRun: { timeout: label + ' did not start in time.', overflow: label + ' returned too much output.', refused: label + ' did not report its version.' },
    },
  };
}

export function pinnedProtocol(input: { release: CraftRelease; label: string; prefix?: readonly string[] }): HeadlessProtocol {
  const { release, label, prefix = [] } = input;
  return {
    label, serverName: release.id,
    args: ({ input, output }) => [...prefix, 'mcp', '--headless', '--automation-read-root', input, '--automation-write-root', output],
    catalog: { name: 'command_list', arguments: {} },
    messages: { timeout: label + ' took too long.', overflow: label + ' returned too much output.', refused: label + ' stopped.' },
  };
}

/** Check MCP's reported version with the same release rule as CLI discovery: the pinned release, or what `accepts` takes. */
export function pinnedVersion(release: CraftRelease, label: string, accepts?: DiscoveryDescriptor['acceptsVersion']): (version: string) => void {
  const expected = accepts ? 'a supported version' : 'version ' + release.version;
  const supported = accepts ?? pinnedProgram(release, label).acceptsVersion;
  return version => {
    const reported = releaseVersionOutput(release.id + ' ' + version, release.versionOutput).slice(release.id.length + 1);
    if (!supported(reported)) throw new Refusal('unavailable', label + ' headless mode did not report ' + expected + '.');
  };
}

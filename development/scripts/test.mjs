import { spawnSync } from 'node:child_process';
import { globSync, mkdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

// The scheduled Craft suite installs third-party engines and FFmpeg. Studio gates use local fixtures only.
const nightly = ['craft-modules.e2e.test.ts', 'anicraft-ffmpeg.e2e.test.ts'].map(name => join('apps', 'server', 'tests', name));
const files = globSync(process.argv.slice(2), { exclude: nightly }).sort();
if (!files.length) throw new Error('No Studio test files matched.');
// Tests make their temporary folders inside .cache, which a fresh checkout does not have.
mkdirSync('.cache', { recursive: true });
// One test file per core. Files run side by side, so each keeps what it writes (folders, HOME, ports, databases) to itself.
const result = spawnSync(process.execPath, [
  '--conditions=@sanaa/source', '--import', 'tsx', '--test', '--test-concurrency=' + availableParallelism(), ...files,
], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

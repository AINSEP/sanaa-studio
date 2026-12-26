import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Runs every named check, even after one fails, and returns the names that failed. */
export function runChecks(names, run) {
  return names.filter(name => !run(name));
}

function runScript(name) {
  process.stdout.write('\n== ' + name + '\n');
  const result = spawnSync('pnpm', ['run', name], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) process.stderr.write(name + ' did not start: ' + result.error.message + '\n');
  return result.status === 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = process.argv.slice(2);
  if (!names.length) throw new Error('Name at least one package script to run.');
  const failed = runChecks(names, runScript);
  process.stdout.write(failed.length ? '\nFailed: ' + failed.join(', ') + '\n' : '\nAll ' + names.length + ' checks passed.\n');
  process.exitCode = failed.length ? 1 : 0;
}

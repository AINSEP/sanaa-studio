import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

if (process.platform === 'linux' && process.arch === 'x64') {
  mkdirSync('apps/server/dist', { recursive: true });
  const result = spawnSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-fstack-protector-strong',
    '-fPIE', '-pie', '-Wl,-z,relro,-z,now,-z,noexecstack', 'apps/server/src/adapters/craft/lockdown.c',
    '-o', 'apps/server/dist/sanaa-lockdown'], { stdio: 'inherit' });
  if (result.status !== 0) throw result.error ?? new Error('Could not compile the Craft launcher.');
}

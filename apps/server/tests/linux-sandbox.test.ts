import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Refusal } from '@sanaa/contracts';
import { macProfile, platformSandbox } from '../src/adapters/craft/sandbox.js';
import { checkStagingScope, resolveStagingScope } from '../src/adapters/craft/staging-scope.js';
import { ProgramFailure, type ProgramRequest } from '../src/adapters/process.js';

const work = '/work';
const staging = '/work/job';
const scope = { work, staging, readable: [staging], writable: [staging + '/out'] };

test('staging must be strictly beneath work, and all scoped paths must belong to that job', () => {
  assert.doesNotThrow(() => checkStagingScope(scope));
  assert.doesNotThrow(() => checkStagingScope({ readable: [], writable: [] }));
  for (const path of [work, '/work/../work', '/work-other/job', 'work/job']) {
    assert.throws(() => checkStagingScope({ ...scope, staging: path }), { code: 'unavailable', message: /outside Sanaa/ });
  }
  assert.throws(() => checkStagingScope({ ...scope, staging: undefined }), { code: 'unavailable', message: /outside the job/ });
  assert.throws(() => checkStagingScope({ ...scope, readable: ['/work/job-other'] }), { code: 'unavailable', message: /outside the job/ });
  assert.throws(() => checkStagingScope({ ...scope, writable: ['/work/other-job'] }), { code: 'unavailable', message: /outside the job/ });
});

test('Linux containment distinguishes paths that differ only by case', () => {
  assert.throws(() => checkStagingScope({ ...scope, work: '/Work' }), { code: 'unavailable', message: /outside Sanaa/ });
  assert.throws(() => checkStagingScope({ ...scope, readable: ['/work/JOB'] }), { code: 'unavailable', message: /outside the job/ });
});

test('staging resolution rejects symlinks to other jobs and staging symlinks outside work', async context => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-linux-sandbox-')));
  context.after(() => rm(root, { recursive: true, force: true }));
  const work = join(root, 'work');
  const staging = join(work, 'job');
  const outside = join(root, 'outside');
  const sibling = join(work, 'sibling');
  const escape = join(staging, 'escape');
  const fakeJob = join(work, 'fake-job');
  const missing = join(staging, 'missing');
  await Promise.all([mkdir(staging, { recursive: true }), mkdir(outside)]);
  await mkdir(sibling);
  await Promise.all([symlink(sibling, escape, 'junction'), symlink(outside, fakeJob, 'junction')]);
  const scope = { work, staging, readable: [staging], writable: [] };
  assert.deepEqual(await resolveStagingScope(scope), scope);
  await assert.rejects(resolveStagingScope({ ...scope, writable: [escape] }), { code: 'unavailable', message: /outside the job/ });
  await assert.rejects(resolveStagingScope({ ...scope, staging: fakeJob, readable: [] }), { code: 'unavailable', message: /outside Sanaa/ });
  await assert.rejects(resolveStagingScope({ ...scope, writable: [missing] }), { code: 'unavailable', message: /could not resolve/ });
});

const failures = [
  ['missing executable', Object.assign(new Error('spawn failed'), { code: 'ENOENT' }), 'bwrap was not found at /usr/bin/bwrap.'],
  ['inaccessible executable', Object.assign(new Error('spawn failed'), { code: 'EACCES' }), 'bwrap could not be executed (permission denied).'],
  ['denied namespace', new ProgramFailure('exit 1', 'bwrap: No permissions to create a new namespace\n'),
    'namespace creation failed: bwrap: No permissions to create a new namespace'],
  ['failed launch inside Bubblewrap', new ProgramFailure('exit 1', 'bwrap: execvp /bin/sh: No such file or directory\n'),
    'bwrap: execvp /bin/sh: No such file or directory'],
  ['exit without stderr', new ProgramFailure('Bubblewrap probe stopped with SIGKILL.', ''), 'Bubblewrap probe stopped with SIGKILL.'],
  ['timeout', new Refusal('unavailable', 'the probe timed out'), 'the probe timed out'],
  ['overflow', new Refusal('invalid_input', 'the probe printed too much output'), 'the probe printed too much output'],
  ['unexpected rejection', undefined, 'the probe could not start.'],
] as const;

for (const [name, failure, diagnostic] of failures) {
  test('Linux readiness reports Bubblewrap ' + name, async () => {
    const sandbox = platformSandbox({ platform: 'linux', policy: 'staging-only', label: 'TestCraft',
      probeProcess: async () => { throw failure; } });
    await assert.rejects(sandbox.ready?.() ?? Promise.resolve(), {
      code: 'unavailable', message: 'TestCraft requires a Linux sandbox. Bubblewrap probe: ' + diagnostic,
    });
  });
}

test('a probe that fails to hide the host filesystem cannot authorize an engine launch', async () => {
  const sandbox = platformSandbox({ platform: 'linux', policy: 'staging-only', probeProcess: async () => '' });
  await assert.rejects(sandbox.wrap({ command: '/engine', args: [] }, { readable: [], writable: [] }), {
    code: 'unavailable', message: 'The engine requires a Linux sandbox. Bubblewrap probe: the probe did not confirm filesystem isolation.',
  });
});

const helper = fileURLToPath(new URL('../dist/sanaa-lockdown', import.meta.url));
const base = [
  '--unshare-all', '--unshare-user', '--new-session', '--die-with-parent',
  '--cap-drop', 'ALL', '--cap-add', 'CAP_SYS_ADMIN', '--cap-add', 'CAP_SETPCAP',
  ...['/lib/x86_64-linux-gnu', '/usr/lib/x86_64-linux-gnu', '/lib64/ld-linux-x86-64.so.2',
    '/usr/lib/locale', '/usr/share/locale', '/usr/share/fonts', '/etc/fonts', '/usr/share/zoneinfo', '/etc/localtime']
    .flatMap(path => ['--ro-bind-try', path, path]),
  '--ro-bind', helper, '/sanaa-lockdown',
];
const start = ['--remount-ro', '/', '--', '/sanaa-lockdown'];

test('Linux probes the real lockdown path and wraps a version check without writable mounts', async () => {
  const calls: ProgramRequest[] = [];
  const sandbox = platformSandbox({ platform: 'linux', policy: 'staging-only', probeProcess: async request => {
    calls.push(request);
    return 'sanaa-probe-confined';
  } });
  const version = await sandbox.wrap({ command: process.execPath, args: ['--version'] }, { readable: [], writable: [] });
  assert.deepEqual(calls.map(({ command, args }) => ({ command, args })), [{
    command: '/usr/bin/bwrap', args: [...base, ...start, '--', '/sanaa-lockdown', '--probe'],
  }]);
  assert.deepEqual(version, { command: '/usr/bin/bwrap', args: [
    ...base, '--ro-bind', await realpath(process.execPath), '/engine/program', ...start, '--', '/engine/program', '--version',
  ] });
});

test('Linux binds the managed install and job read-only and seals each writable overlay', async context => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-managed-')));
  context.after(() => rm(root, { recursive: true, force: true }));
  const staging = join(root, 'work', 'job');
  const writable = [join(staging, 'home'), join(staging, 'out')];
  await Promise.all(writable.map(path => mkdir(path, { recursive: true })));
  const install = join(root, 'install');
  await mkdir(install);
  const command = join(install, 'cli');
  await writeFile(command, 'fixture');
  const sandbox = platformSandbox({ platform: 'linux', install, work: join(root, 'work'), probeProcess: async () => 'sanaa-probe-confined' });
  const job = { staging, writable, readable: [staging] };
  assert.deepEqual(await sandbox.wrap({ command, args: ['mcp'] }, job), {
    command: '/usr/bin/bwrap', args: [...base, '--ro-bind', install, '/engine', '--ro-bind', staging, staging,
      ...writable.flatMap(path => ['--bind', path, path]), ...start, ...writable, '--', '/engine/cli', 'mcp'],
  });
  await assert.rejects(sandbox.wrap({ command: process.execPath, args: [] }, job), { code: 'unavailable', message: 'Invalid engine installation.' });
});

test('launcher failures remain unavailable while engine crashes retain their identity', () => {
  const sandbox = platformSandbox({ platform: 'linux' });
  for (const reason of ['bwrap: permission denied', 'sanaa-lockdown: mount_setattr', 'sanaa-lockdown: seccomp']) {
    const refusal = sandbox.refusal(new ProgramFailure('exit 125', reason));
    assert.equal(refusal?.code, 'unavailable');
    assert.equal(refusal?.message, 'The engine requires a Linux sandbox. Bubblewrap probe: ' + reason);
  }
  assert.equal(sandbox.refusal(new ProgramFailure('exit 1', 'engine panic')), undefined);
});

test('Seatbelt still emits the same profile for a managed staged job', () => {
  const profile = macProfile({ ...scope, policy: 'staging-only', program: '/engine/tool', home: '/Users/me', hidden: ['/sanaa'] });
  assert.equal(profile, [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(deny file-write*)',
    '(allow file-write* (subpath "/work/job/out") (literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper"))',
    '(deny file-read*)',
    '(allow file-read* (subpath "/System/Library") (subpath "/usr/lib") (subpath "/private/var/db/dyld") (subpath "/System/Cryptexes/OS")'
      + ' (subpath "/System/Volumes/Preboot/Cryptexes/OS") (subpath "/Library/Fonts") (subpath "/Library/ColorSync") (subpath "/usr/share/icu")'
      + ' (subpath "/usr/share/locale") (subpath "/usr/share/zoneinfo") (subpath "/private/var/db/timezone")'
      + ' (literal "/") (literal "/var") (literal "/tmp") (literal "/etc") (literal "/dev/null") (literal "/dev/zero")'
      + ' (literal "/dev/dtracehelper") (literal "/dev/random") (literal "/dev/urandom") (literal "/private/etc/localtime"))',
    '(deny file-read* (subpath "/Users/me") (subpath "/sanaa") (subpath "/Users") (subpath "/private/var/folders") (subpath "/private/tmp") (subpath "/Volumes"))',
    '(allow file-read* (subpath "/engine") (subpath "/work/job") (literal "/engine/tool"))',
    '(allow file-read-metadata (literal "/engine") (literal "/") (literal "/work") (literal "/work/job") (literal "/System") (literal "/usr")'
      + ' (literal "/private/var/db") (literal "/private/var") (literal "/private") (literal "/System/Cryptexes")'
      + ' (literal "/System/Volumes/Preboot/Cryptexes") (literal "/System/Volumes/Preboot") (literal "/System/Volumes")'
      + ' (literal "/Library") (literal "/usr/share") (literal "/dev") (literal "/private/etc"))',
    '(deny process-exec*)',
    '(allow process-exec (literal "/engine/tool"))',
  ].join('\n'));
});

import assert from 'node:assert/strict';
import { chmod, copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { baseEnvironment } from '../src/environment.js';
import { createInventory, parseOpencodeAuth } from '../src/inventory.js';

// Redacted `opencode auth list` output: the box drawing and ANSI colour stay, key values do not.
const environmentOnly = [
  '\u001b[1m┌  Credentials ─────────────────────┐\u001b[0m',
  '│                                   │',
  '└───────────────────────────────────┘',
  '\u001b[1m┌  Environment ─────────────────────┐\u001b[0m',
  '│  SubQ                             │',
  '│  SUBQ_API_KEY                     │',
  '└───────────────────────────────────┘',
].join('\n');

const credentials = [
  '\u001b[1m┌  Credentials ─────────────────────┐\u001b[0m',
  '│  SubQ                             │',
  '│  oauth                            │',
  '└───────────────────────────────────┘',
  '\u001b[1m┌  Environment ─────────────────────┐\u001b[0m',
  '│                                   │',
  '└───────────────────────────────────┘',
].join('\n');

test('SubQ under Environment is an API key, not a sign-in', () => {
  assert.equal(parseOpencodeAuth(environmentOnly), 'signed-out');
});

test('SubQ under Credentials is signed in', () => {
  assert.equal(parseOpencodeAuth(credentials), 'signed-in');
});

// Studio strips SUBQ_API_KEY, so OpenCode lists no Environment section and a signed-out owner has SubQ nowhere.
const nowhere = [
  '\u001b[1m┌  Credentials ─────────────────────┐\u001b[0m',
  '│  Anthropic                        │',
  '│  oauth                            │',
  '└───────────────────────────────────┘',
].join('\n');

test('a readable list without SubQ anywhere is signed out', () => {
  assert.equal(parseOpencodeAuth(nowhere), 'signed-out');
  assert.equal(parseOpencodeAuth('Credentials\n  Other\n'), 'signed-out');
});

test('output without a Credentials section leaves the sign-in unverified', () => {
  assert.equal(parseOpencodeAuth(''), 'unknown');
  assert.equal(parseOpencodeAuth('Error: unknown command "auth"\n'), 'unknown');
});

test('a section ends at its box close, a new box or a plain heading', () => {
  // OpenCode's own layout: each section opens with ┌ and closes with └ and a count.
  const afterClose = ['┌  Credentials', '│', '●  Anthropic oauth', '│', '└  1 credentials', 'SubQ is available as a provider'].join('\n');
  const laterBox = ['┌  Credentials', '●  Anthropic oauth', '┌  Providers', '●  SubQ'].join('\n');
  const laterHeading = ['Credentials', '  Anthropic', 'Providers', '  SubQ'].join('\n');
  for (const output of [afterClose, laterBox, laterHeading]) assert.equal(parseOpencodeAuth(output), 'signed-out');
  assert.equal(parseOpencodeAuth(['┌  Credentials', '│', '●  SubQ oauth', '│', '└  1 credentials'].join('\n')), 'signed-in');
});

test('inventory prefers an executable OPENCODE_BIN and falls back to PATH for invalid overrides', async context => {
  const home = await mkdtemp(join(tmpdir(), 'sanaa-opencode-'));
  context.after(() => rm(home, { recursive: true, force: true }));
  const override = join(home, 'opencode-cli.sh');
  const nonExecutable = join(home, 'non-executable.sh');
  const fixture = new URL('../../../apps/server/tests/fixtures/opencode-cli.sh', import.meta.url);
  await copyFile(fixture, override);
  await chmod(override, 0o700);
  await copyFile(fixture, nonExecutable);
  await chmod(nonExecutable, 0o600);
  await writeFile(join(home, 'opencode-cli'), '#!/bin/sh\nprintf "Credentials\\n"\n', { mode: 0o700 });
  const base = baseEnvironment({ HOME: home, PATH: [home, process.env.PATH].join(delimiter) });

  for (const candidate of [override, nonExecutable, home, 'opencode-cli.sh']) {
    const inventory = createInventory({ ...base, OPENCODE_BIN: candidate, SUBQ_API_KEY: 'fixture-key', OTHER_TOKEN: 'fixture-token' });
    const { providers, env } = await inventory({ refresh: true });
    const opencode = providers.find(provider => provider.id === 'opencode');
    assert.equal(opencode?.installed, true);
    assert.equal(opencode?.auth, candidate === override ? 'signed-in' : 'signed-out', candidate);
    assert.equal(env.OPENCODE_BIN, candidate === override ? override : undefined);
    assert.equal(env.SUBQ_API_KEY, undefined);
    assert.equal(env.OTHER_TOKEN, undefined);
  }
});

test('inventory accepts an auth listing from a probe with a numeric exit status', async context => {
  const home = await mkdtemp(join(tmpdir(), 'sanaa-opencode-'));
  context.after(() => rm(home, { recursive: true, force: true }));
  const binary = join(home, 'probe.sh');
  await writeFile(binary, "#!/bin/sh\nprintf 'Credentials\\n  SubQ oauth\\n'\nexit 1\n", { mode: 0o700 });
  const inventory = createInventory({ ...baseEnvironment({ HOME: home, PATH: process.env.PATH }), OPENCODE_BIN: binary });
  const { providers } = await inventory({ refresh: true });
  assert.equal(providers.find(provider => provider.id === 'opencode')?.auth, 'signed-in');
});

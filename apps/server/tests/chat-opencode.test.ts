import assert from 'node:assert/strict';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { providerStatuses, settingsDefaults } from '@sanaa/contracts';
import { z } from 'zod';
import { chatCall, nativeTurn, spoken, subprocessFixture } from './fixtures/chat-host.js';

test('opencode runs with Full CLI access, and says why when a single ability is off', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('opencode');
  context.after(() => app.close());
  const first = await nativeTurn(app, 'opencode');
  // The whole reply is the message, so a failed turn shows its error event.
  assert.match(spoken(first), /Started fixture at \/library with subq\/subq-savant-1\.4/, first);
  const second = await nativeTurn(app, 'opencode');
  assert.match(spoken(second), /Resumed fixture at \/library with subq\/subq-savant-1\.4/, second);
  await chatCall(app, 'studio.settings.set', { personalCliTools: false });
  const refused = await nativeTurn(app, 'opencode');
  assert.match(refused, /OpenCode cannot switch single abilities off/);
  assert.doesNotMatch(refused, /Started fixture|Resumed fixture/);
  assert.doesNotMatch(spoken(refused), /Started fixture|Resumed fixture/);
});

test('the CLI uses the owner’s data and configuration directories even with login environment off', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('opencode');
  context.after(() => app.close());
  const paths = { XDG_DATA_HOME: join(app.bin, 'data-home'), XDG_CONFIG_HOME: join(app.bin, 'config-home') };
  const previous = { XDG_DATA_HOME: process.env.XDG_DATA_HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
  context.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, paths);
  await writeFile(join(app.bin, 'xdg-expectation.json'), JSON.stringify(paths));
  await chatCall(app, 'studio.settings.set', { cliCapabilities: { ...settingsDefaults.cliCapabilities, loginEnvironment: false } });
  const reply = await nativeTurn(app, 'opencode');
  assert.match(spoken(reply), /Started fixture at \/library/, reply);
});

test('opencode with Full CLI access off refuses to run even when signed in to SubQ', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture('opencode', { fullAccess: false });
  try {
    const first = await nativeTurn(app, 'opencode');
    assert.match(first, /OpenCode cannot be restricted to Studio MCP tools/);
    assert.doesNotMatch(first, /Started fixture|Resumed fixture/);
    assert.doesNotMatch(spoken(first), /Started fixture|Resumed fixture/);
    await writeFile(join(app.bin, 'opencode-signed-out'), '');
    const { providers } = z.object({ providers: providerStatuses }).parse(await chatCall(app, 'chat.providers', { refresh: true }));
    assert.equal(providers.find(row => row.id === 'opencode')?.auth, 'signed-out');
    assert.match(await nativeTurn(app, 'opencode'), /OpenCode is not signed in\. Run `opencode auth login`/);
  } finally { await app.close(); }
});

test('opencode checks isolation before discovering the missing SubQ model', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture('opencode', { fullAccess: false });
  try {
    await writeFile(join(app.bin, 'opencode-no-savant'), '');
    const reply = await nativeTurn(app, 'opencode');
    assert.match(reply, /OpenCode cannot be restricted to Studio MCP tools/);
    assert.doesNotMatch(reply, /Started fixture/, 'No other model is launched in its place.');
    assert.doesNotMatch(spoken(reply), /Started fixture/, 'No other model is launched in its place.');
  } finally { await app.close(); }
});

test('opencode inventory respects the executable override without granting native access', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('opencode', { fullAccess: false });
  context.after(() => app.close());
  const pathBinary = join(app.bin, 'opencode');
  const override = join(app.bin, 'owner opencode.sh');
  await rename(pathBinary, override);
  await rename(pathBinary + '.mjs', override + '.mjs');
  await writeFile(pathBinary, '#!/bin/sh\nprintf "Credentials\\n"\n', { mode: 0o700 });

  const previous = { OPENCODE_BIN: process.env.OPENCODE_BIN, SUBQ_API_KEY: process.env.SUBQ_API_KEY };
  context.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.OPENCODE_BIN = override;
  process.env.SUBQ_API_KEY = 'fixture-key';
  const { providers } = z.object({ providers: providerStatuses }).parse(await chatCall(app, 'chat.providers', { refresh: true }));
  assert.equal(providers.find(row => row.id === 'opencode')?.auth, 'signed-in');
  assert.deepEqual(providers.filter(row => 'model' in row), []);
  assert.match(await nativeTurn(app, 'opencode'), /OpenCode cannot be restricted to Studio MCP tools/);
});

test('OpenCode refuses a live list containing only another provider', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('opencode');
  context.after(() => app.close());
  await writeFile(join(app.bin, 'opencode-no-savant'), '');
  const reply = await nativeTurn(app, 'opencode');
  assert.ok(reply.includes('OpenCode cannot launch a SubQ model. Check that the CLI lists a SubQ model.'), reply);
  assert.doesNotMatch(reply, /Started fixture|Resumed fixture/);
  assert.doesNotMatch(spoken(reply), /Started fixture|Resumed fixture/);
});

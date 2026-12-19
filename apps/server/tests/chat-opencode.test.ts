import assert from 'node:assert/strict';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { providerStatuses } from '@sanaa/contracts';
import { z } from 'zod';
import { chatCall, nativeTurn, subprocessFixture } from './fixtures/chat-host.js';

test('opencode refuses native access even when signed in to SubQ', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture('opencode');
  try {
    const first = await nativeTurn(app, 'opencode');
    assert.match(first, /OpenCode cannot be restricted to Studio MCP tools/);
    assert.doesNotMatch(first, /Started fixture|Resumed fixture/);
    await writeFile(join(app.bin, 'opencode-signed-out'), '');
    const { providers } = z.object({ providers: providerStatuses }).parse(await chatCall(app, 'chat.providers', { refresh: true }));
    assert.equal(providers.find(row => row.id === 'opencode')?.auth, 'signed-out');
    assert.match(await nativeTurn(app, 'opencode'), /OpenCode is not signed in\. Run `opencode auth login`/);
  } finally { await app.close(); }
});

test('opencode checks isolation before discovering the missing pinned model', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture('opencode');
  try {
    await writeFile(join(app.bin, 'opencode-no-savant'), '');
    const reply = await nativeTurn(app, 'opencode');
    assert.match(reply, /OpenCode cannot be restricted to Studio MCP tools/);
    assert.doesNotMatch(reply, /Started fixture/, 'No other model is launched in its place.');
  } finally { await app.close(); }
});

test('opencode inventory respects the executable override without granting native access', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('opencode');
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
  assert.match(await nativeTurn(app, 'opencode'), /OpenCode cannot be restricted to Studio MCP tools/);
});

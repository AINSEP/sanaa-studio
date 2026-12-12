import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { providerStatuses } from '@sanaa/contracts';
import { z } from 'zod';
import { chatCall, nativeTurn, subprocessFixture } from './fixtures/chat-host.js';

test('opencode launches the pinned SubQ model with MCP config, a stdin prompt and CLI resume', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture('opencode');
  try {
    const first = await nativeTurn(app, 'opencode');
    for (const shown of [/Started fixture at \/library with subq\/subq-savant-1\.4/, /"kind":"ext","name":"model","data":\{"model":"subq\/subq-savant-1\.4"\}/]) assert.match(first, shown);
    assert.match(await nativeTurn(app, 'opencode'), /Resumed fixture at \/library/);
    await writeFile(join(app.bin, 'opencode-signed-out'), '');
    const { providers } = z.object({ providers: providerStatuses }).parse(await chatCall(app, 'chat.providers', { refresh: true }));
    assert.equal(providers.find(row => row.id === 'opencode')?.auth, 'signed-out');
    assert.match(await nativeTurn(app, 'opencode'), /OpenCode is not signed in\. Run `opencode auth login`/);
  } finally { await app.close(); }
});

test('opencode refuses the turn when its CLI does not list the pinned model', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture('opencode');
  try {
    await writeFile(join(app.bin, 'opencode-no-savant'), '');
    const reply = await nativeTurn(app, 'opencode');
    assert.match(reply, /OpenCode cannot launch subq\/subq-savant-1\.4\. Run `opencode auth login` and choose SubQ/);
    assert.doesNotMatch(reply, /Started fixture/, 'No other model is launched in its place.');
  } finally { await app.close(); }
});

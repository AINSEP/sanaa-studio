import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { createNativeAgentRuntime } from '@jini-ai/agent-runtime';
import { modelCatalog } from '../src/model-catalog.js';
import { listAgents } from '../src/agents.js';

test('OpenCode offers every model the CLI lists and takes a typed one, with SubQ still the default', { skip: process.platform === 'win32' }, async context => {
  const bin = await mkdtemp(join(tmpdir(), 'sanaa-opencode-'));
  context.after(() => rm(bin, { recursive: true, force: true }));
  await writeFile(join(bin, 'opencode'), "#!/bin/sh\nprintf 'subq/subq-savant-1.4\\nanthropic/claude-sonnet-5-5\\nopenai/gpt-6.2\\n'\n", { mode: 0o700 });
  const env = { PATH: bin + delimiter + '/usr/bin' + delimiter + '/bin', HOME: bin };
  const runtime = createNativeAgentRuntime({ env });
  context.after(() => runtime.dispose({}));
  const def = runtime.getAgentDef({ id: 'opencode' })!;
  const found = await modelCatalog({ runtime, def, env, cwd: bin, policy: {} });
  assert.equal(found.source, 'live');
  assert.ok(found.models.some(row => row.id === 'openai/gpt-6.2'));
  assert.ok(found.catalog?.launchFingerprint);
  const [agent] = await listAgents({ providers: [{ id: 'opencode', installed: true, auth: 'signed-in' }], env, personal: false });
  assert.deepEqual(agent?.models?.map(model => model.id).filter(id => id.includes('/')).sort(),
    ['anthropic/claude-sonnet-5-5', 'openai/gpt-6.2', 'subq/subq-savant-1.4']);
  assert.equal(agent?.supportsCustomModel, true);
  assert.equal(agent?.defaultModelResolution?.id, 'subq/subq-savant-1.4');
});

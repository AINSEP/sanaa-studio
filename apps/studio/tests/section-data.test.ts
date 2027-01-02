import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';
import { pluginsData } from '../src/sections/plugins/data.js';
import { agentPluginsData } from '../src/sections/agent-plugins/data.js';
import { skillsData } from '../src/sections/skills/data.js';
import { connectorsData } from '../src/sections/connectors/data.js';
import { secretsData } from '../src/sections/secrets/data.js';

test('a ZIP file that cannot be read answers with why, and nothing is installed', async () => {
  const requests: unknown[] = [];
  const api = createApi(async path => { requests.push(path); return Response.json({ ok: true, value: [] }); });
  const gone = { arrayBuffer: async () => { throw new DOMException('The file could not be read.', 'NotReadableError'); } } as unknown as Blob;
  assert.deepEqual(await agentPluginsData(api).installFile(gone),
    { ok: false, code: 'invalid_input', message: 'This ZIP file could not be read. Choose it again.' });
  assert.deepEqual(requests, []);
});

test('sections refresh typed rows and keep owner values out of tools and state', async () => {
  const requests: unknown[] = [];
  const api = createApi(async (path, options) => {
    const body = JSON.parse(String(options?.body ?? '{}'));
    requests.push([path, body]);
    const value = body.action ? { id: 'example', label: 'Token', revision: 1, value: body.value } : [];
    return Response.json({ ok: true, value });
  });
  const secrets = secretsData(api);
  for (const section of [pluginsData(api), agentPluginsData(api), skillsData(api), connectorsData(api), secrets]) {
    await section.refresh();
    assert.deepEqual(section.state().rows, []);
    assert.ok(section.examples.length);
  }
  assert.deepEqual(requests, ['plugins', 'agent_plugins', 'skills', 'connectors', 'secrets'].map(id =>
    ['/api/tools/call', { id: id + '.list', input: {} }]));
  const saved = await secrets.add({ label: 'Token', value: 'fake-fixture-only' });
  assert.deepEqual(saved, { ok: true, value: { id: 'example', label: 'Token', revision: 1 } });
  assert.deepEqual(requests.at(-1), ['/api/secrets', { action: 'add', label: 'Token', value: 'fake-fixture-only' }]);
  assert.doesNotMatch(JSON.stringify(secrets.state()), /fake-fixture/);
});

test('an older list reply cannot overwrite newer state and an approval can be replayed', async () => {
  let finish!: (response: Response) => void;
  const first = new Promise<Response>(resolve => { finish = resolve; });
  let count = 0;
  const api = createApi(async (_, options) => {
    const body = JSON.parse(String(options?.body));
    if (body.id === 'skills.remove') {
      assert.deepEqual(body, { id: 'skills.remove', input: { toolId: 'skill_review' }, approval: 'card' });
      return Response.json({ ok: true, value: { removed: true } });
    }
    if (!count++) return first;
    return Response.json({ ok: true, value: [] });
  });
  const skills = skillsData(api);
  const stale = skills.refresh();
  assert.equal(skills.state().loading, true);
  await skills.refresh();
  finish(Response.json({ ok: false, code: 'busy', message: 'Wait' }));
  await stale;
  assert.deepEqual(skills.state(), { rows: [], loading: false });
  assert.deepEqual(await skills.remove('skill_review', 'card'), { ok: true, value: { removed: true } });
});

test('the GitHub preset binds a privately supplied token to the published MCP endpoint', async () => {
  const posted: unknown[] = [];
  const data = secretsData(createApi(async (_, options) => {
    posted.push(JSON.parse(String(options?.body)));
    return Response.json({ ok: true, value: { label: 'GitHub', id: 'example', revision: 1 } });
  }));
  const preset = data.examples.find(row => row.label === 'GitHub');
  assert.ok(preset);
  assert.deepEqual(posted, []);
  await data.add({ ...preset, value: 'fake-github-fixture' });
  assert.deepEqual(posted, [{ action: 'add', label: 'GitHub', endpoint: 'https://api.githubcopilot.com/mcp/', value: 'fake-github-fixture' }]);
});

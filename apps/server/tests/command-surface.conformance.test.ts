import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { defineTool, empty, exampleId, studioLimits } from '@sanaa/contracts';
import { z } from 'zod';
import { bindCommands, commandSurfaceTesting } from '../src/adapters/jini/command-surface.js';
import { compose } from '../src/composition/index.js';

const context = { kind: 'external-agent' } as const;
type Surface = ReturnType<typeof bindCommands>;
type Host = Awaited<ReturnType<typeof compose>>;
const content = z.array(z.object({ type: z.literal('text'), text: z.string() })).min(1);
const description = z.object({ inputSchema: z.unknown(), inputExample: z.record(z.string(), z.unknown()).optional(), unavailableReason: z.string().optional() });

async function withHost(work: (host: Host) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-surface-'));
  try {
    const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
    try { await work(host); }
    finally { await host.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
}

function call(surface: Surface, name: string, input: unknown = {}) { return surface.call({ name, input }, { context }); }
function payload(result: Awaited<ReturnType<typeof call>>): unknown { return JSON.parse(content.parse(result.content)[0]!.text); }

test('studio.ids.new returns distinct fresh UUIDs through the read-only agent surface', () => withHost(async host => {
  const seen = new Set<string>();
  for (const count of [1, 3, 21]) {
    const reply = await call(host.commands, 'execute_readonly_delegated_tool', { toolId: 'studio.ids.new', input: { count } });
    const { ids } = z.object({ ids: z.array(z.uuidv4()).length(count) }).parse(payload(reply));
    const previous = seen.size;
    for (const id of ids) seen.add(id);
    assert.equal(seen.size, previous + count);
  }
}));

test('studio.ids.new refuses counts outside the host budget and non-integers', () => withHost(async host => {
  for (const count of [-1, 0, studioLimits.uuidBatch + 1, 1.5, 'two', null]) {
    const reply = await call(host.commands, 'execute_readonly_delegated_tool', { toolId: 'studio.ids.new', input: { count } });
    assert.equal(reply.isError, true, String(count));
  }
}));

test('canvas artboard preview reaches the read-only command surface as a downscaled PNG', () => withHost(async host => {
  const documentId = randomUUID(), artboardId = randomUUID();
  const input = { documentId, artboardId };
  const created = await host.dispatcher.call({ id: 'canvas.document.create',
    input: { id: documentId, artboardId, pageId: randomUUID(), name: 'Preview' } }, 'owner');
  assert.ok(created.ok);
  const counts = await host.library.counts({});
  const reply = await call(host.commands, 'execute_readonly_delegated_tool', { toolId: 'canvas.artboard.preview', input });
  assert.notEqual(reply.isError, true);
  const image = z.tuple([z.object({ type: z.literal('image'), mimeType: z.literal('image/png'), data: z.string() })])
    .parse(reply.content)[0];
  const png = await sharp(Buffer.from(image.data, 'base64')).metadata();
  assert.deepEqual([png.format, png.width, png.height], ['png', 512, 288]);
  assert.deepEqual(await host.library.counts({}), counts);
}));

test('the Sanaa surface conforms and reports every quarantined command', () => withHost(async host => {
  const { assertCommandSurface } = await commandSurfaceTesting();
  // Jini's conformance helper expects exactly the canonical meta tools. Check the opt-in extension separately.
  const { tools } = host.commands;
  assert.deepEqual(tools.slice(4).map(tool => tool.name), ['wait_for']);
  await assertCommandSurface({ ...host.commands, tools: tools.slice(0, 4) });
  const quarantined: string[] = [];
  for (const [id, tool] of host.registry) {
    const reply = await call(host.commands, 'describe_tool', { id });
    const descriptor = description.safeParse(reply.isError ? {} : payload(reply));
    if (!descriptor.success || !descriptor.data.inputSchema || !descriptor.data.inputExample) {
      quarantined.push(id + ' — ' + (descriptor.data?.unavailableReason ?? 'No schema or example'));
    }
    assert.doesNotThrow(() => z.toJSONSchema(tool.input, { io: 'input' }), id);
    assert.ok(tool.input.safeParse(tool.example).success, id + ' example failed Zod validation');
  }
  assert.deepEqual(quarantined, [], 'Quarantined commands:\n' + quarantined.join('\n'));
}));

test('a correct first execute dispatches, invalid inputs and readonly writes never dispatch', () => withHost(async host => {
  const dispatches: unknown[] = [];
  const dispatcher = { ...host.dispatcher, call: (...args: Parameters<Host['dispatcher']['call']>) => {
    dispatches.push(args[0]); return host.dispatcher.call(...args);
  } };
  const surface = bindCommands({ ...host, dispatcher });
  assert.deepEqual(payload(await call(surface, 'wait_for', { seconds: 0 })), { waitedSeconds: 0 });
  assert.equal(dispatches.length, 0);
  const reply = await call(surface, 'execute_readonly_delegated_tool', { toolId: 'get_page_context', input: {} });
  // Installable modules depend on the host platform's engine pins, so the expected list comes from the real host.
  const direct = await host.dispatcher.call({ id: 'get_page_context', input: {} }, 'agent');
  assert.ok(direct.ok);
  const { installableModules } = direct.value as { installableModules: unknown };
  assert.deepEqual(payload(reply), { route: '/library', selectedIds: [], visibleIds: [], installableModules });
  assert.equal(dispatches.length, 1);
  await assertRepair(surface, { toolId: 'canvas.layer.add', input: invalidLayer(host, 'left') }, '/layer/bounds/x');
  await assertRepair(surface, { toolId: 'canvas.layer.add', input: invalidLayer(host, 0.9) }, '/layer/bounds');
  const readonly = await call(surface, 'execute_readonly_delegated_tool', { toolId: 'asset.rename', input: { id: exampleId, name: 'New' } });
  assert.equal(readonly.isError, true);
  assert.equal(dispatches.length, 1);
  const refusal = await call(surface, 'execute_delegated_tool', { toolId: 'asset.get', input: { id: exampleId } });
  assert.equal(refusal.isError, true);
  assert.match(content.parse(refusal.content)[0]!.text, /Asset not found/);
}));

function invalidLayer(host: Host, x: string | number) {
  const example = z.object({ layer: z.object({ bounds: z.object({}).passthrough() }).passthrough() }).passthrough()
    .parse(host.registry.get('canvas.layer.add')?.example);
  return { ...example, layer: { ...example.layer, bounds: { ...example.layer.bounds, x } } };
}

async function assertRepair(surface: Surface, input: { toolId: string; input: object }, path: string) {
  const response = await call(surface, 'execute_delegated_tool', input);
  assert.equal(response.isError, true);
  const recovery = z.object({ stage: z.literal('invalid_command_arguments'), command: description,
    issues: z.array(z.object({ path: z.string() })) }).parse(response.structuredContent);
  assert.ok(recovery.command.inputSchema);
  assert.ok(recovery.command.inputExample);
  assert.ok(recovery.issues.some(issue => issue.path === path));
}

test('search projects keyword hits and a new registry revision and exposes approval responses with an owner check', () => withHost(async host => {
  const hits = z.array(z.object({ id: z.string(), inputSignature: z.string() }));
  const search = async (query: string) => hits.parse(payload(await call(host.commands, 'search_tools', { query })));
  for (const [query, id] of [
    ['typefaces', 'fonts.search'], ['active brand voice', 'brand.get'], ['find footage', 'library.find'],
    ['Make a story version of my poster', 'canvas.artboard.resize_copy'],
    ['Delete an empty artboard', 'canvas.artboard.delete'],
  ] as const) {
    const results = await search(query);
    assert.ok(results.some(hit => hit.id === id));
    assert.ok(results.every(hit => Buffer.byteLength(hit.inputSignature) <= 300));
  }
  const tool = 'chat.approval.respond';
  assert.ok((await search(tool)).some(hit => hit.id === tool));
  assert.ok(description.parse(payload(await call(host.commands, 'describe_tool', { id: tool }))).inputSchema);
  const denied = await host.dispatcher.call({ id: tool, input: { id: exampleId, approve: true } }, 'agent');
  assert.deepEqual(denied, { ok: false, code: 'approval_self_response', message: 'Only the owner can answer an approval card.' });
  const handle = host.tools.attach([{ derived: { 'test.module': 'read' }, tools: [defineTool({ id: 'test.module', description: 'A fixture module.',
    input: empty, example: {}, keywords: ['persimmon'], risk: 'read', run: () => 'installed' })] }]);
  assert.ok((await search('persimmon')).some(hit => hit.id === 'test.module'));
  assert.equal(content.parse((await call(host.commands, 'execute_readonly_delegated_tool', { toolId: 'test.module' })).content)[0]!.text, 'installed');
  assert.ok(host.tools.detach(handle));
  assert.ok(!(await search('persimmon')).some(hit => hit.id === 'test.module'), 'A detached batch leaves the command surface.');
  assert.equal((await call(host.commands, 'execute_readonly_delegated_tool', { toolId: 'test.module' })).isError, true);
}));

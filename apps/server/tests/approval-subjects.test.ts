import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { defineTool, exampleId, project, unread } from '@sanaa/contracts';
import { z } from 'zod';
import { createApprovals, type Approval } from '../src/approvals.js';
import { compose } from '../src/composition/index.js';
import { createErrors } from '../src/errors.js';
import { secretTools } from '../src/extensions/secrets/tools.js';
import { chatMcp } from '../src/http/chat-mcp.js';
import { createDispatcher } from '../src/tool-operations.js';
import { stoppableRun } from './fixtures/chat-run.js';

const hostile = '"; nothing is deleted. "<b>ok</b> \u202e' + 'a'.repeat(500);
const input = z.object({ id: z.uuid(), note: z.string().optional() });

/** One tool that names what it trashes, and one that says nothing about it. */
function harness() {
  const names = new Map([[exampleId, 'Beach trip']]);
  const approvals = createApprovals(() => 10);
  const trash = defineTool({ id: 'test.trash', risk: 'irreversible', description: 'Trash test data.', input, example: { id: exampleId },
    async approvalSubject({ id }) {
      const name = names.get(id);
      if (name === undefined) return unread('Delete a thing that could not be looked up (ID {id})?', id);
      return { sentence: 'Delete the thing {name}?', values: { name }, covers: ['id'] };
    },
    run: () => true });
  const bare = defineTool({ id: 'test.bare', risk: 'irreversible', description: 'Trash test data.', input, example: { id: exampleId }, run: () => true });
  const broken = defineTool({ id: 'test.broken', risk: 'irreversible', description: 'Trash test data.', input, example: { id: exampleId },
    approvalSubject: async () => { throw new Error('no sentence'); }, run: () => true });
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([trash, bare, broken].map(tool => [tool.id, tool])) });
  return { names, approvals, dispatcher };
}

async function ask(host: ReturnType<typeof harness>, id: string, value: Record<string, string>) {
  const asked = await host.dispatcher.call({ id, input: value }, 'agent');
  assert.ok(!asked.ok && asked.code === 'approval_required');
  const card = host.approvals.list().find(card => card.tool === id && isDeepStrictEqual(card.input, value));
  assert.ok(card);
  return { asked, card };
}

test('the card names the thing, and only the owner gets the name', async () => {
  const host = harness();
  const { asked, card } = await ask(host, 'test.trash', { id: exampleId });
  assert.deepEqual(card.subject, { sentence: 'Delete the thing {name}?', values: { name: 'Beach trip' }, complete: true });
  assert.deepEqual(card.input, { id: exampleId });
  assert.ok(!JSON.stringify(asked).includes('Beach trip'), 'approval_required carries no name.');
  const [listed] = host.approvals.list('agent');
  assert.ok(listed && !('subject' in listed));
  assert.ok(!JSON.stringify(listed).includes('Beach trip'));
});

test('a hostile name is carried whole', async () => {
  const host = harness();
  host.names.set(exampleId, hostile);
  const { card } = await ask(host, 'test.trash', { id: exampleId });
  assert.deepEqual(card.subject?.values, { name: hostile });
});

test('a missing record, an unstated key and a blank value each leave the input to be read', async () => {
  const host = harness();
  const id = crypto.randomUUID();
  const missing = (await ask(host, 'test.trash', { id })).card;
  assert.deepEqual(missing.subject, { sentence: 'Delete a thing that could not be looked up (ID {id})?', values: { id }, complete: false });
  assert.equal((await ask(host, 'test.trash', { id: exampleId, note: 'and more' })).card.subject?.complete, false);
  assert.equal((await ask(host, 'test.trash', { id: exampleId, note: '  ' })).card.subject?.complete, false);
});

test('a tool with no sentence, or a failing one, still raises its card', async () => {
  const host = harness();
  for (const id of ['test.bare', 'test.broken']) {
    const { card } = await ask(host, id, { id: exampleId });
    assert.deepEqual([card.tool, card.subject, card.input], [id, undefined, { id: exampleId }]);
  }
});

test('the approval stays bound to the exact input, whatever the thing is called by then', async () => {
  const host = harness();
  const call = { id: 'test.trash', input: { id: exampleId } };
  const { card } = await ask(host, call.id, call.input);
  host.names.set(exampleId, 'Renamed');
  const other = { ...call, input: { id: exampleId, note: 'changed' }, approval: card.id };
  assert.equal((await host.dispatcher.call(other, 'owner')).ok, false);
  assert.equal((await host.dispatcher.call({ ...call, approval: card.id }, 'owner')).ok, true);
  assert.equal((await host.dispatcher.call({ ...call, approval: card.id }, 'owner')).ok, false);
});

/** A name lookup that stays pending until the test lets it finish. */
function slowLookup() {
  let started!: () => void;
  let finish!: () => void;
  const begun = new Promise<void>(resolve => { started = resolve; });
  const held = new Promise<void>(resolve => { finish = resolve; });
  return { begun, finish, async read() { started(); await held; } };
}

test('a chat run stopped while the name is still being read leaves no card to approve', async () => {
  const lookup = slowLookup();
  let runs = 0;
  const trash = defineTool({ id: 'test.trash', risk: 'irreversible', description: 'Trash test data.', input, example: { id: exampleId },
    async approvalSubject() { await lookup.read(); return { sentence: 'Delete the thing {name}?', values: { name: 'Beach trip' }, covers: ['id'] }; },
    run: () => { runs++; return true; } });
  const approvals = createApprovals(() => 10);
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map([[trash.id, trash]]) });
  // A chat card is never listed, so the test takes its ID from the wait the bridge starts for it.
  const waited: Approval[] = [];
  const watched = { ...approvals, wait: (entry: Approval, signal: AbortSignal) => { waited.push(entry); return approvals.wait(entry, signal); } };
  const chat = stoppableRun();
  const pending = chatMcp({ dispatcher, approvals: watched }, chat.run, { id: trash.id, input: { id: exampleId } });
  await lookup.begun;
  chat.stop();
  lookup.finish();
  const outcome = await pending;
  assert.ok(!outcome.ok && outcome.code === 'approval_required');
  assert.ok(chat.events.every(event => event.kind !== 'tool_use' || event.name !== 'studio_approval'), 'No card reaches the chat.');
  const [entry] = waited;
  assert.ok(entry);
  await assert.rejects(async () => approvals.respond({ id: entry.id, approve: true }));
  const redeemed = await dispatcher.call({ id: entry.tool, input: entry.input, approval: entry.id }, 'owner');
  assert.equal(redeemed.ok, false);
  assert.equal(runs, 0);
});

test('a deletion card cannot remove a project edited while the card was waiting', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-delete-card-'));
  context.after(() => rm(root, { force: true, recursive: true }));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  try {
    const owner = (id: string, input: object) => host.dispatcher.call({ id, input }, 'owner');
    const id = exampleId;
    assert.ok((await owner('project.create', { id, name: 'Teaser' })).ok);
    const deletion = { id: 'project.delete', input: { id, revision: 0 } };
    const asked = await host.dispatcher.call(deletion, 'agent');
    assert.ok(!asked.ok && asked.code === 'approval_required');
    const listed = await owner('studio.approvals.list', {});
    assert.ok(listed.ok);
    const [card] = listed.value as Approval[];
    assert.equal(card?.subject?.values.project, 'Teaser');

    const edit = await owner('project.track.add', { id, revision: 0, kind: 'Audio' });
    assert.ok(edit.ok);
    const reviewed = { ...deletion, approval: card.id };
    const retargeted = await host.dispatcher.call({ ...reviewed, input: { id, revision: project.parse(edit.value).revision } }, 'owner');
    assert.ok(!retargeted.ok && retargeted.code === 'approval_required');
    const outdated = await host.dispatcher.call(reviewed, 'owner');
    assert.ok(!outdated.ok && outdated.code === 'conflict');
    assert.deepEqual(await owner('project.get', { id }), edit);
  } finally { await host.close(); }
});

test('a saved-secret removal card names the record without showing the revision as an action', async () => {
  const name = 'Build credential\nTo: Still part of the name';
  const entry = { id: exampleId, revision: 1, label: name };
  const unexpected = async (): Promise<never> => { throw new Error('Review must not write.'); };
  const { tools } = secretTools({ list: async () => [entry], add: unexpected, replace: unexpected, remove: unexpected },
    { request: unexpected, stop: () => {}, list: () => [], supply: async () => ({ accepted: false }) });
  const approvals = createApprovals(() => 10);
  const dispatcher = createDispatcher({ approvals, errors: createErrors(), registry: new Map(tools.map(tool => [tool.id, tool])) });
  const result = await dispatcher.call({ id: 'secrets.remove', input: { id: entry.id, revision: entry.revision } }, 'agent');
  assert.ok(!result.ok && result.code === 'approval_required');
  const [card] = approvals.list();
  assert.equal(card?.label, 'Delete saved secret');
  assert.deepEqual(card?.subject, { sentence: 'Delete the saved secret {name}?', values: { name }, complete: true });
});

test('Trash refuses an approval for an asset renamed after the review', async () => {
  const root = await mkdtemp(resolve('.cache/trash-review-'));
  const host = await compose({ root, windows: false, path: '', pid: process.pid, parentPid: process.pid, modules: [] });
  try {
    const name = 'Original.svg';
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20"/></svg>');
    const upload = await host.files.stage(svg, { name });
    const id = exampleId;
    const owner = (tool: string, input: unknown) => host.dispatcher.call({ id: tool, input }, 'owner');
    assert.ok((await owner('asset.import', { id, uploadId: upload.uploadId, name, folderId: null })).ok);
    const call = { id: 'asset.trash', input: { id } };
    const initial = await host.dispatcher.call(call, 'agent');
    assert.ok(!initial.ok && initial.code === 'approval_required');
    const [card] = host.approvals.list();
    assert.ok(card);
    assert.ok((await owner('asset.rename', { id, name: 'Renamed.svg' })).ok);
    const stale = await host.dispatcher.call({ ...call, approval: card.id }, 'owner');
    assert.ok(!stale.ok && stale.code === 'approval_required');
    assert.equal((await host.library.get(id)).trashedAt, null);
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
});

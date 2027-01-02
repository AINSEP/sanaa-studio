import assert from 'node:assert/strict';
import test from 'node:test';
import { designDocuments, exampleId, figDocuments, type ModuleViewHost } from '@sanaa/contracts';
import { commandDocument } from '@sanaa/contracts/browser';
import { craftActions, isCraftPageAsset, useCraftDocuments } from '../src/pages/craft-documents/hooks.js';
import { runHook } from './run-hook.js';

test('the FigCraft picker uses provenance for JSON and renamed native projects', () => {
  const fig = { engine: 'figcraft', formats: figDocuments };
  const design = { engine: 'designcraft', formats: designDocuments };
  const json = { mime: 'application/json', name: 'Example.json', provenance: null } as const;
  const authored = { ...json, provenance: { operation: 'fig.convert', sourceIds: [exampleId], params: { format: 'json' } } };
  const native: Parameters<typeof isCraftPageAsset>[0] = { mime: 'application/x-craft-project', name: 'Renamed',
    provenance: { operation: 'asset.import', sourceIds: [], params: { engine: 'figcraft', originalExtension: '.figcraft' } } };

  assert.equal(isCraftPageAsset(json, fig), false);
  assert.equal(isCraftPageAsset(authored, fig), true);
  assert.equal(isCraftPageAsset(authored, design), false);
  assert.equal(isCraftPageAsset(native, fig), true);
});

test('the FigCraft picker keeps the documents it read when a later Library page fails', async t => {
  const document = { id: exampleId, name: 'Design', blob: 'a'.repeat(64), mime: 'application/x-figma', bytes: 1,
    folderId: null, trashedAt: null, createdAt: 0, probe: {}, provenance: null };
  const read = async (_tool: string, input: unknown) => {
    const { kind, after } = input as { kind?: string; after?: string };
    assert.equal(kind, 'project');
    return after ? undefined : { items: [document], next: exampleId };
  };
  const hook = runHook(() => useCraftDocuments(read, figDocuments, 'figcraft'));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.deepEqual(hook.current?.map(item => item.id), [exampleId]);
  assert.equal(hook.current?.incomplete, true);
});

test('cancelling a Studio export calls its engine job tool with the active ID', async () => {
  const calls: { tool: string; input: unknown }[] = [];
  const host: ModuleViewHost = {
    t: key => key,
    invoke: async (tool, input) => { calls.push({ tool, input }); },
    read: async () => undefined,
    followJob: () => () => undefined,
  };
  await craftActions(host, 'figcraft').cancel(exampleId);
  await craftActions(host, 'designcraft').cancel(exampleId);
  assert.deepEqual(calls, [
    { tool: 'fig.job.cancel', input: { id: exampleId } },
    { tool: 'design.job.cancel', input: { id: exampleId } },
  ]);
});

/** An editor whose history is a number: a command adds `cost` to it, and Undo moves it by `back`. */
function commandEditor({ cost = 1, back = -1 } = {}) {
  const state = { at: 0, undos: 0 };
  const frame = { ownerDocument: { visibilityState: 'visible', activeElement: null } } as unknown as HTMLIFrameElement;
  const editor = commandDocument(frame, {
    loaded: async () => true, open: async () => undefined, look: async () => { throw new Error('Not looked at.'); },
    save: async () => ({ name: 'a', bytes: new Uint8Array() }),
    mark: async () => String(state.at),
    execute: async step => { state.at += cost; if (step.command === 'fail') throw new Error('Broke.'); },
    undo: async () => { state.undos += 1; state.at += back; },
  });
  return { state, commands: editor.commands! };
}
const edit = (...names: string[]) => names.map(command => ({ command, params: {} }));
const inexact = /could not be taken back exactly\. Check the document with Undo and Redo/;

test('reverting stops after four undos for each command the AI edit ran', async () => {
  for (const [steps, most] of [[edit('a'), 4], [edit('a', 'b', 'c'), 12]] as const) {
    const lost = commandEditor({ back: 1 });
    await lost.commands.run(steps);
    await assert.rejects(lost.commands.revert(), inexact);
    assert.equal(lost.state.undos, most);
  }
  const failed = commandEditor({ back: 1 });
  await assert.rejects(failed.commands.run(edit('a', 'fail', 'c')), /Step 2/);
  await assert.rejects(failed.commands.revert(), inexact);
  assert.equal(failed.state.undos, 8, 'The command that failed part-way counts.');
});

test('reverting stops as soon as the document is back where it was', async () => {
  for (const cost of [1, 4]) {
    const editor = commandEditor({ cost });
    await editor.commands.run(edit('a', 'b', 'c'));
    await editor.commands.revert();
    assert.deepEqual(editor.state, { at: 0, undos: 3 * cost });
  }
});

test('a project is opened over the open one only once the Library has what was saved', async () => {
  const project = { edits: 0, opened: [] as string[] };
  const frame = { ownerDocument: { visibilityState: 'visible', activeElement: null } } as unknown as HTMLIFrameElement;
  const editor = commandDocument(frame, {
    loaded: async () => true, execute: async () => undefined, undo: async () => undefined, look: async () => { throw new Error('Not looked at.'); },
    open: async ({ name }) => { project.opened.push(name); project.edits = 0; },
    opens: () => 'instead',
    save: async () => ({ name: 'Trip.fcproj', bytes: new Uint8Array() }),
    mark: async () => String(project.edits),
  });
  const open = (name: string) => editor.open({ name, bytes: new Uint8Array() });
  await open('Trip.fcproj');
  project.edits = 1;
  // The Library did not take this one, so it never tells the page.
  await editor.save();
  await assert.rejects(open('Other.fcproj'), /Save it first/);
  await editor.save();
  // Work done while the Library was writing is not in what it got.
  project.edits = 2;
  editor.filed!();
  await assert.rejects(open('Other.fcproj'), /Save it first/);
  await editor.save();
  editor.filed!();
  await open('Other.fcproj');
  assert.deepEqual(project.opened, ['Trip.fcproj', 'Other.fcproj']);
});

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isNativeCraftAsset, type EditorStep, type LiveEditorDocument, type ModuleAsset, type ModulePublication, type ModuleServices } from '@sanaa/contracts';
import { documentTools, type DocumentToolsConfig } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';

const ids = { clip: '00000000-0000-4000-8000-000000000001', project: '00000000-0000-4000-8000-000000000002', save: '00000000-0000-4000-8000-000000000003', music: '00000000-0000-4000-8000-000000000004' };
const config: DocumentToolsConfig = {
  moduleId: 'demo', version: '1.0.0', label: 'Demo', namespace: 'demo', noun: 'project', accepts: 'a video or project',
  documentName: asset => asset.name, adds: asset => asset.kind !== 'project', example: { command: 'demo.run', params: {} },
};
const encode = (text: string) => new TextEncoder().encode(text);

function fixture(assets: ModuleAsset[], overrides: Partial<DocumentToolsConfig> = {}) {
  const shown: string[] = [];
  const heard: string[] = [];
  const published: ModulePublication[] = [];
  const editor = {
    open: async ({ name }: { name: string }) => { heard.push('open ' + name); },
    provide: async ({ name }: { name: string }) => { heard.push('provide ' + name); },
    save: async () => ({ name: 'Trip.fcproj', bytes: encode('project') }),
    saved: async (name: string) => { heard.push('saved ' + name); },
    commands: {
      run: async (steps: readonly EditorStep[]) => { heard.push('run ' + steps.map(step => step.command).join(',')); return steps.map(() => '{"ok":true}'); },
      revert: async () => { heard.push('revert'); },
      look: async () => ({ picture: encode('png'), text: '{"clips":1}' }),
    },
  } as unknown as LiveEditorDocument;
  const services = {
    staging: async () => {
      const directory = await mkdtemp(join(tmpdir(), 'sanaa-document-'));
      return { directory, dispose: () => rm(directory, { recursive: true, force: true }) };
    },
    library: {
      read: async (id: string) => {
        const found = assets.find(asset => asset.assetId === id);
        if (!found) throw new Error('missing');
        return found;
      },
      publishMany: async ({ outputs }: { outputs: ModulePublication[] }) => {
        for (const output of outputs) assert.equal(String(await readFile(output.path)), 'project');
        published.push(...outputs);
        return { resultAssetIds: [ids.save], notices: [] };
      },
    },
  } as unknown as ModuleServices;
  const files = { read: async (path: string) => encode(path), write: async (path: string, bytes: Uint8Array) => { await (await import('node:fs/promises')).writeFile(path, bytes); } };
  const { tools, derived } = documentTools({ ...config, ...overrides }, { editors: { connect: async () => editor, show: (id: string) => { shown.push(id); } }, files }, { services, signal: new AbortController().signal });
  const call = (name: string, input: object) => tools.find(tool => tool.id === 'demo.document.' + name)!.execute(input, { caller: 'agent' });
  return { call, shown, heard, published, tools, derived, editor };
}
const file = (assetId: string, name: string, extra: Partial<ModuleAsset> = {}) =>
  ({ assetId, name, path: '/library/' + name, mime: 'video/mp4', kind: 'video', probe: {}, ...extra }) as ModuleAsset;

test('only successful agent opens show the editor', async () => {
  const { call, tools, shown, editor } = fixture([file(ids.clip, 'Trip.mp4')]);
  const input = { assetId: ids.clip };
  await tools.find(tool => tool.id === 'demo.document.open')!.execute(input, { caller: 'owner' });
  await call('look', {});
  await call('edit', addClip);
  assert.deepEqual(shown, []);
  await call('open', input);
  assert.deepEqual(shown, ['demo']);
  editor.open = async () => { throw new Error('open failed'); };
  await assert.rejects(call('open', input), /open failed/);
  assert.deepEqual(shown, ['demo']);
});

test('commands run on the open document, and the answer holds their output, its state and a picture', async () => {
  const { call, heard } = fixture([]);
  const { content } = await call('edit', { steps: [{ command: 'clip.add', params: {} }] }) as { content: { text?: string; data?: string }[] };
  assert.deepEqual(JSON.parse(content[0]!.text!), { note: 'Edited the open project.', state: '{"clips":1}', output: ['{"ok":true}'] });
  assert.equal(Buffer.from(content[1]!.data!, 'base64').toString(), 'png');
  await call('revert', {});
  assert.deepEqual(heard, ['run clip.add', 'revert']);
});

type Answer = { content: { text?: string }[] };
const addClip = { steps: [{ command: 'clip.add', params: {} }] };
const unpicturedEdit = 'Edited the open project. The edit was made, but no picture of it could be taken: no frame was presented. ' +
  'Do not run the steps again; call demo.document.look to see the result.';

test('a look without a picture still answers with the text and says why there is none', async () => {
  const { call, editor } = fixture([]);
  editor.commands!.look = async () => ({ text: '{"clips":1}', missing: 'no frame was presented' });
  const { content } = await call('look', {}) as Answer;
  assert.equal(content.length, 1);
  assert.deepEqual(JSON.parse(content[0]!.text!),
    { note: 'The open project. No picture of it could be taken: no frame was presented.', state: '{"clips":1}' });
});

test('an edit without a picture is reported as made with the state afterwards, and can be taken back', async () => {
  const { call, heard, editor } = fixture([]);
  editor.commands!.look = async () => ({ text: '{"clips":2}', missing: 'no frame was presented' });
  const { content } = await call('edit', addClip) as Answer;
  assert.equal(content.length, 1);
  assert.deepEqual(JSON.parse(content[0]!.text!), { note: unpicturedEdit, state: '{"clips":2}', output: ['{"ok":true}'] });
  assert.deepEqual(await call('revert', {}), { reverted: true });
  assert.deepEqual(heard, ['run clip.add', 'revert']);
});

test('a failed command or revert is still an error', async () => {
  const { call, editor } = fixture([]);
  editor.commands!.run = async () => { throw new Error('unknown command'); };
  editor.commands!.revert = async () => { throw new Error('there is no AI edit'); };
  await assert.rejects(call('edit', addClip), /unknown command/);
  await assert.rejects(call('revert', {}), /there is no AI edit/);
});

test('an edit whose whole look fails is reported as made, says why, and can still be taken back', async () => {
  const { call, heard, editor } = fixture([]);
  editor.commands!.look = async () => { throw new Error('no frame was presented'); };
  const { content } = await call('edit', addClip) as Answer;
  assert.equal(content.length, 1);
  assert.deepEqual(JSON.parse(content[0]!.text!), { note: unpicturedEdit, output: ['{"ok":true}'] });
  await assert.rejects(call('look', {}), /no frame was presented/);
  await call('revert', {});
  assert.deepEqual(heard, ['run clip.add', 'revert']);
});

test('a saved project records every file added to it, under the name the editor gives it', async () => {
  const { call, heard, published } = fixture([file(ids.clip, 'a.mp4'), file(ids.music, 'b.wav')]);
  for (const assetId of [ids.clip, ids.music, ids.clip]) await call('open', { assetId });
  await call('save', { id: ids.save });
  assert.equal(published[0]!.name, 'Trip.fcproj');
  assert.deepEqual(published[0]!.provenance.sourceIds, [ids.music, ids.clip]);
  assert.equal(heard.at(-1), 'saved Trip.fcproj');
});

test('a project gets the files it was made from first, except ones that are gone, and still records them', async () => {
  const provenance = { sourceIds: [ids.clip, ids.save], operation: 'demo.document.save', params: {} };
  const project = file(ids.project, 'Trip.fcproj', { kind: 'project', mime: 'application/x-craft-project', provenance });
  const { call, heard, published } = fixture([file(ids.clip, 'a.mp4'), project]);
  await call('open', { assetId: ids.project });
  assert.deepEqual(heard, ['provide a.mp4', 'open Trip.fcproj']);
  await call('save', { id: ids.save });
  assert.deepEqual(published[0]!.provenance.sourceIds, [ids.project, ids.clip]);
});

test('every tool a module lists is registered with its risk', () => {
  const { tools, derived } = fixture([]);
  assert.deepEqual(tools.map(tool => tool.id).sort(), Object.keys(derived).sort());
  assert.equal(derived['demo.document.look'], 'read');
  assert.equal(derived['demo.document.edit'], 'write');
});

test('only a known project ending or a short one is dropped from a name', () => {
  assert.deepEqual(['Trip.fcproj', 'Logo.vectorcraft', 'a.b.png', 'St. Louis plan'].map(stem), ['Trip', 'Logo', 'a.b', 'St. Louis plan']);
});

test('a project belongs to its engine whether a file, an editor or a job of that module made it', () => {
  const made = (params: Record<string, string | { id: string; version: string }>, name = 'Cube') => isNativeCraftAsset(
    { mime: 'application/x-craft-project', name, provenance: { sourceIds: [], operation: 'made', params } }, 'texturecraft');
  assert.equal(made({ format: 'texturecraft' }), true);
  assert.equal(made({ engine: 'texturecraft', version: '0.7.4' }), true);
  assert.equal(made({ format: 'tcraft', engine: { id: 'texturecraft-cli', version: '0.7.4' } }), true);
  assert.equal(made({ format: 'tcraft', engine: { id: 'deckcraft-cli', version: '0.20.0' } }, 'Cube.texturecraft'), false);
});

test('each tool that needs the editor page says how to open it', () => {
  const { tools } = fixture([]);
  for (const name of ['open', 'look', 'edit', 'save']) {
    const description = tools.find(tool => tool.id === 'demo.document.' + name)!.description;
    assert.match(description, /studio\.navigate \(route "\/modules\/demo\/editor"\)/, name);
  }
});

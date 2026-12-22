import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ModuleServices } from '@sanaa/contracts';
import { decode, encode } from '@sanaa/craft/testing/page';
import { materialEditorActions, mcraftFromSbs, type MaterialEngine } from '../src/editor-actions.js';

/** A MaterialCraft engine that notes what it was asked and writes the staged source, marked by the kind of run. */
function engine() {
  const runs: string[] = [];
  return { runs, engine: {
    async inspect() { return { text: '{"nodes":1}' }; },
    async edit({ directory, sources, plan }: Parameters<MaterialEngine['edit']>[0]) {
      runs.push(plan.input.kind + ' ' + sources[0]!.name);
      const path = join(directory, 'result');
      await writeFile(path, String(await readFile(sources[0]!.path)) + '+' + plan.input.kind);
      return { files: [{ path, key: 'result', extension: plan.format }] };
    },
  } as unknown as MaterialEngine };
}
const context = () => ({
  signal: new AbortController().signal,
  files: { read: (path: string) => readFile(path), write: (path: string, bytes: Uint8Array) => writeFile(path, bytes) },
  services: { staging: async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sanaa-material-'));
    return { directory, dispose: () => rm(directory, { recursive: true, force: true }) };
  } } as unknown as ModuleServices,
});

test('an edit runs on a copy and pictures a render of the result', async () => {
  const fake = engine();
  const result = await materialEditorActions(fake.engine).edit({ bytes: encode('doc'), steps: [{ command: 'graph.comment.add', params: {} }] }, context());
  assert.equal(decode(result.bytes), 'doc+edit');
  assert.equal(decode(result.picture), 'doc+edit+preview');
  assert.deepEqual(fake.runs, ['edit document.mcraft', 'preview document.mcraft']);
});

test('an .sbs package is opened as .mcraft, and anything else as it is', async () => {
  const fake = engine();
  const converted = await mcraftFromSbs(fake.engine, { name: 'Wood.sbs', bytes: encode('xml') }, context());
  assert.equal(converted.name, 'Wood.mcraft');
  assert.deepEqual(fake.runs, ['edit document.sbs']);
  const same = { name: 'Wood.mcraft', bytes: encode('zip') };
  assert.equal(await mcraftFromSbs(fake.engine, same, context()), same);
});

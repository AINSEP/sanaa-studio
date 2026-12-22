import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ModuleServices } from '@sanaa/contracts';
import { decode, encode } from '@sanaa/craft/testing/page';
import { textureEditorActions, type TextureEngine } from '../src/editor-actions.js';

test('an edit runs the commands on a copy and pictures a render of the result', async () => {
  const runs: string[] = [];
  const engine = {
    async inspect() { return '{"layers":2}'; },
    async edit({ directory, sources, plan }: Parameters<TextureEngine['edit']>[0]) {
      runs.push(plan.format + (plan.input.preview ? ' preview' : ''));
      const path = join(directory, 'result');
      await writeFile(path, [String(await readFile(sources[0]!.path)), ...plan.steps.map(step => step.command)].join('+'));
      return { files: [{ path, key: 'result', extension: plan.format }] };
    },
  } as unknown as TextureEngine;
  const context = {
    signal: new AbortController().signal,
    files: { read: (path: string) => readFile(path), write: (path: string, bytes: Uint8Array) => writeFile(path, bytes) },
    services: { staging: async () => {
      const directory = await mkdtemp(join(tmpdir(), 'sanaa-texture-'));
      return { directory, dispose: () => rm(directory, { recursive: true, force: true }) };
    } } as unknown as ModuleServices,
  };
  const result = await textureEditorActions(engine).edit({ bytes: encode('doc'), steps: [{ command: 'layer.add.fill', params: {} }] }, context);
  assert.equal(decode(result.bytes), 'doc+layer.add.fill');
  assert.equal(decode(result.picture), 'doc+layer.add.fill');
  assert.equal(result.text, '{"layers":2}');
  assert.deepEqual(runs, ['tcraft', 'png preview']);
});

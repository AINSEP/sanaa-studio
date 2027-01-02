import assert from 'node:assert/strict';
import test from 'node:test';
import type { EditorDocument } from '@sanaa/contracts';
import { keepExport } from '../src/editor-frame/exports.js';
import type { Session } from '../src/shared/hooks.js';

const file: EditorDocument = { name: 'Slide 1.png', bytes: new TextEncoder().encode('png') };
const t = (key: string, values: Record<string, string> = {}) => key.replace(/\{(\w+)\}/g, (_match, name: string) => values[name]!);

function studio(accepts: boolean, filed: { name?: string } | undefined = {}) {
  const heard: unknown[] = [];
  const session = {
    api: { stage: async ({ name }: File) => { if (!accepts) throw Object.assign(new Error('Choose a supported file.'), { code: 'invalid_input' }); return { uploadId: 'upload', name }; } },
    invoke: async (id: string, input: unknown) => { heard.push([id, input]); return filed; },
    setSuccess: (text: string) => { heard.push(text); },
    setNotice: (text: string) => { heard.push('failed: ' + text); },
  } as unknown as Session;
  return { heard, keep: () => keepExport(session, { file, t, download: ({ name }) => { heard.push('download ' + name); } }) };
}

test('a file an editor exports becomes a Library item', async () => {
  const { heard, keep } = studio(true);
  await keep();
  assert.deepEqual(heard, [['asset.import', { id: 'upload', uploadId: 'upload', name: 'Slide 1.png', folderId: null, distinct: true }], 'Added Slide 1.png to the Library.']);
});

test('an export whose name the Library already uses is announced under the number it was given', async () => {
  const { heard, keep } = studio(true, { name: 'Slide 1-2.png' });
  await keep();
  assert.equal(heard.at(-1), 'Added Slide 1-2.png to the Library.');
});

test('an export that could not be staged is downloaded, and the notice still says why it is not in the Library', async () => {
  const { heard, keep } = studio(false);
  await keep();
  assert.deepEqual(heard, ['download Slide 1.png', 'failed: Choose a supported file. Downloaded Slide 1.png.']);
});

test('an export the Library refuses is downloaded without a success notice over the refusal', async () => {
  const { heard, keep } = studio(true, null as never);
  await keep();
  assert.deepEqual(heard.slice(1), ['download Slide 1.png']);
});

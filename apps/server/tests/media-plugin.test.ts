import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publishedArchives } from '@sanaa/ffmpeg/releases';
import { mountMediaPlugin } from '../src/composition/media-plugin.js';

test('mounts a plugin overlay with additional manifest metadata', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-plugin-'));
  try {
    const base = await mountMediaPlugin();
    const path = join(root, 'overlay.json');
    const example = base.tools[0]!.example as { id: string };
    await writeFile(path, JSON.stringify({ id: 'custom-media', extends: example.id,
      capabilities: ['transcode'], guidance: ['Choose a video.'], metadata: { source: 'fixture' } }));
    const { tools: [tool] } = await mountMediaPlugin(path);
    const baseResult = await base.tools[0]!.execute(example, { caller: 'agent' }) as { summary: string };
    const result = await tool!.execute({ id: 'custom-media' }, { caller: 'agent' });
    assert.deepEqual(result, { id: 'custom-media', parent: example.id, summary: baseResult.summary,
      installer: { tag: 'ffmpeg-9.1-sanaa.2', version: '9.1', license: 'LGPL-2.1-or-later', archives: publishedArchives },
      capabilities: ['transcode'], guidance: ['Choose a video.'] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

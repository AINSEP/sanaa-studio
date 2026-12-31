import builtIn from './fixtures/built-in-tool-risks.json' with { type: 'json' };
import modules from './fixtures/module-tool-risks.json' with { type: 'json' };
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

test('bundled FFmpeg instructions reference registered tools and explain the shell fallback', async () => {
  const plugin = await mountMediaPlugin('content/agent-plugin-overlays/ffmpeg-transcode/jini/guidance.json');
  const result = await plugin.tools[0]!.execute({ id: 'sanaa/ffmpeg-media' }, { caller: 'agent' }) as { guidance: string[] };
  const guide = result.guidance.join(' ');
  const names = guide.match(/\b[a-z_]\w*(?:\.[a-z_]\w*)+\b/g) ?? [];
  for (const name of names) assert.ok(Object.hasOwn({ ...builtIn, ...modules }, name), name);
  assert.match(guide, /video\.transcode.*shell.*inputPath.*ffmpegPath/);
  assert.match(guide, /asset\.save_generated with path relative to the chat folder/);
});

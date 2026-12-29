import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mountMediaPlugin } from '../../apps/server/src/composition/media-plugin.ts';
import { catalog, counts } from './catalog.mjs';

const root = fileURLToPath(new URL('../../content/agent-plugins/', import.meta.url));
const id = 'sanaa/craft-modules';
const caller = { caller: 'agent' };

const examples = {
  'Make this photo brighter': 'photocraft',
  'Cut the start off this video': 'filmcraft',
  'Raise the volume of this voice recording': 'soundcraft',
  'Make this title move over the footage': 'effectcraft',
  'Draw a logo that stays sharp at any size': 'vectorcraft',
  'Rate the photos from this shoot': 'lightcraft',
  'Lay out this two-page brochure': 'designcraft',
  'Make a mockup of this sign-in screen': 'figcraft',
  'Move the closing slide to the end': 'deckcraft',
  'Turn the third page of this PDF upright': 'pdfcraft',
  'Paint a stripe on this 3D model': 'texturecraft',
  'Build a reusable brushed metal material': 'materialcraft',
  'Animate this drawn character frame by frame': 'anicraft',
};

test('each Craft playbook teaches commands from its current pinned catalog', async () => {
  const { tools: [loader] } = await mountMediaPlugin(undefined, root);
  const folders = await readdir(new URL('../../content/agent-plugins/craft-modules/skills/', import.meta.url));
  assert.deepEqual(folders.sort(), ['craft-router', ...Object.keys(counts)].sort());
  for (const skill of Object.keys(counts)) {
    const { guidance } = await loader.execute({ id, skill }, caller);
    const { release, ids, unavailable } = await catalog(skill);
    assert.ok(guidance.includes('Engine version ' + release.version + '.'), skill);
    // Module playbooks reserve inline code for engine command IDs.
    const commands = Array.from(guidance.matchAll(/`([^`\n]+)`/gu), match => match[1]);
    assert.ok(commands.length, skill + ' has no commands');
    for (const command of commands) {
      assert.ok(ids.includes(command), skill + ' has no pinned command ' + command);
      assert.ok(!unavailable.includes(command), skill + ' cannot run ' + command + ' headlessly');
    }
  }
});

test('the router examples select and load the expected individual module skills', async () => {
  const { tools: [loader] } = await mountMediaPlugin(undefined, root);
  const router = await loader.execute({ id }, caller);
  assert.equal(router.skill, 'craft-router');
  const rows = Array.from(router.guidance.matchAll(/^\| [^|]+ \| ([^|]+) \| ([a-z]+) \|$/gmu), match => [match[1], match[2]]);
  assert.deepEqual(Object.fromEntries(rows), examples);
  assert.equal(rows.length, Object.keys(examples).length);
  for (const [, skill] of rows) {
    const result = await loader.execute({ id, skill }, caller);
    assert.equal(result.skill, skill);
    assert.deepEqual(Array.from(result.guidance.matchAll(/^name: (.+)$/gmu), match => match[1]), [skill]);
  }
  const studio = await loader.execute({ id: 'sanaa/sanaa-studio' }, caller);
  assert.equal(studio.skill, 'sanaa-studio');
  await assert.rejects(loader.execute({ id, skill: '../photocraft' }, caller), { code: 'not_found' });
});

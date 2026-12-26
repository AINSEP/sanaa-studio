import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generate } from './generated.mjs';
import { prepared } from './states.mjs';

test('a prepared state runs after the ordinary document and adds its identifiers', async () => {
  const ordinary = { setup: async () => 3, relativePaths: true };
  const state = { when: /nothing selected/u, steps: async (_context, first) => ({ layer: first + 1 }) };
  const document = prepared(ordinary, state);
  const reply = await document.setup({});
  assert.deepEqual(reply, { first: 3, last: { layer: 4 } });
  assert.deepEqual(document.ids(reply), { id: 3, layer: 4 });
  assert.equal(document.relativePaths, true);
});

test('a second state runs after the first and both add identifiers', async () => {
  const ordinary = { setup: async () => 3 };
  const layer = { when: /no layer/u, steps: async (_context, first) => ({ layer: first + 1 }) };
  const clip = { when: /no clip/u, steps: async (_context, first) => ({ clip: first + 2 }) };
  const document = prepared(ordinary, layer, clip);
  const reply = await document.setup({});
  assert.deepEqual(reply, { first: 3, earlier: [{ layer: 4 }], last: { clip: 5 } });
  assert.deepEqual(document.ids(reply), { id: 3, layer: 4, clip: 5 });
});

test('a property path, a new file and a channel are not mistaken for other inputs', () => {
  const context = command => ({ command, ids: {}, paths: { input: { 'page.idml': '/job/input/page.idml' }, output: '/job/output' },
    folders: { input: '/job/input' }, relative: false });
  assert.deepEqual(generate('{layer?, path|prop}', context('prop.reset')), { path: 'transform/opacity' });
  assert.match(generate('{path}', context('book.new')).path, /^\/job\/output\//u);
  assert.deepEqual(generate('{channel}', context('tool.material')), { channel: 'baseColor' });
});

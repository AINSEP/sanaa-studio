import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasEdits } from '../src/pages/canvas-edit-model.js';
import { createApi } from '../src/shared/api.js';

const target = { documentId: 'drawing', artboardId: 'front', revision: 12 };

function editor(result?: unknown) {
  const calls: unknown[] = [];
  const notices: string[] = [];
  const changes: unknown[] = [];
  const saved: unknown[] = [];
  const model = canvasEdits({
    t: key => key,
    interaction: { selection: ['a', 'b'], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' },
    session: { api: createApi(fetch), stamp: 0, notice: '', succeeded: false, setSuccess: () => undefined, refresh: () => undefined,
      setNotice: value => { notices.push(String(value)); },
      async invoke(id, input) { calls.push({ id, input }); return result; },
    },
    async save(write) { const value = await write(target); saved.push(value); return value; },
    async setInteraction(value) { changes.push(value); return true; },
    marquee: async () => assert.fail('Unexpected marquee'),
  });
  return { model, calls, notices, changes, saved };
}

test('canvas selection can replace, remove, or add a layer without persisting a document edit', async () => {
  const { model, changes, calls } = editor();
  assert.equal(await model.selectLayer('c'), true);
  assert.equal(await model.selectLayer('a', true), true);
  assert.equal(await model.selectLayer('c', true), true);
  assert.deepEqual(changes, [{ selection: ['c'] }, { selection: ['b'] }, { selection: ['a', 'b', 'c'] }]);
  assert.deepEqual(calls, []);
});

test('SVG drops reject the wrong extension or oversized content before a tool call', async () => {
  const { model, notices, calls, saved } = editor();
  await model.dropSvg(new File(['<svg/>'], 'drawing.png'), 'Choose SVG');
  await model.dropSvg(new File([' '.repeat(96_001)], 'drawing.svg'), 'SVG too big');
  assert.deepEqual(notices, ['Choose SVG', 'SVG too big']);
  assert.deepEqual(calls, []);
  assert.deepEqual(saved, []);
});

test('an SVG import saves the document from the tool envelope', async () => {
  const updated = { id: target.documentId, revision: 13 };
  const { model, calls, saved, notices } = editor({ document: updated });
  const form = new FormData();
  form.set('svg', new File(['<svg/>'], 'Drawing.SVG'));
  await model.importSvg(form);
  assert.deepEqual(calls, [{ id: 'canvas.svg.import', input: { ...target, name: 'Drawing.SVG', svg: '<svg/>' } }]);
  assert.deepEqual(saved, [updated]);
  assert.deepEqual(notices, []);
});

test('the canvas reports an unconfirmed inline text edit as unsuccessful', async () => {
  const { model, calls, saved } = editor({ revision: 13 });
  assert.equal(await model.gesture({ kind: 'text', id: 'title', text: 'Revised' }), false);
  assert.deepEqual(calls, [{ id: 'canvas.layer.text', input: { ...target, id: 'title', text: 'Revised' } }]);
  assert.deepEqual(saved, [{ revision: 13 }]);
});

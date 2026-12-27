import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasEdits, useInteraction } from '../src/pages/canvas-edit-model.js';
import { createApi } from '../src/shared/api.js';
import { runHook } from './run-hook.js';

const target = { documentId: 'drawing', artboardId: 'front', revision: 12 };

function editor(result?: unknown) {
  const calls: unknown[] = [];
  const notices: string[] = [];
  const changes: unknown[] = [];
  const saved: unknown[] = [];
  const interaction = { selection: ['a', 'b'], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' as const };
  const model = canvasEdits({
    t: key => key,
    async saveSelection(write) { return write(target, interaction.selection); },
    session: { api: createApi(fetch), stamp: 0, notice: '', succeeded: false, setSuccess: () => undefined, refresh: () => undefined,
      setNotice: value => { notices.push(String(value)); },
      async invoke(id, input) { calls.push({ id, input }); return result; },
    },
    async save(write) { const value = await write(target); saved.push(value); return value; },
    async setInteraction(value) { changes.push(typeof value === 'function' ? value(interaction) : value); return true; },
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
  await model.dropSvg(new File([' '.repeat(1_000_001)], 'drawing.svg'), 'SVG too big');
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

test('an unfocused canvas reads its view and claims that same view on focus', async context => {
  const browser = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  let focused = false;
  Object.assign(globalThis, { window: browser, document: Object.assign(new EventTarget(), { hasFocus: () => focused, visibilityState: 'visible' }) });
  context.after(() => { Reflect.deleteProperty(globalThis, 'window'); Reflect.deleteProperty(globalThis, 'document'); });
  const calls: { id: string; input: { view: string } }[] = [];
  const api = createApi(async (_path, request) => {
    calls.push(JSON.parse(String(request?.body)));
    return Response.json({ ok: true, value: { selection: [], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' } });
  });
  const noop = () => undefined;
  const session = { api, stamp: 0, notice: '', succeeded: false, setNotice: noop, setSuccess: noop, refresh: noop, invoke: async () => undefined };
  const hook = runHook(() => useInteraction(session, target));
  try {
    await hook.settle();
    const read = calls[0]!;
    assert.equal(read.id, 'canvas.interaction.get');
    assert.match(read.input.view, /^[\da-f-]{36}$/i);
    assert.ok(calls.every(call => call.id === 'canvas.interaction.get'));
    focused = true;
    browser.dispatchEvent(new Event('focus'));
    await hook.settle();
    assert.deepEqual(calls.filter(call => call.id === 'canvas.interaction.set'), [
      { id: 'canvas.interaction.set', input: { documentId: target.documentId, artboardId: target.artboardId, view: read.input.view } },
    ]);
  } finally { hook.unmount(); await hook.settle(); }
});

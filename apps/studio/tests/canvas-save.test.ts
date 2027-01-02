import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { exampleId, type Layer } from '@sanaa/contracts';
import { createApi } from '../src/shared/api.js';
import { canvasBasics } from '../src/pages/canvas-basics-model.js';
import { canvasEdits } from '../src/pages/canvas-edit-model.js';
import { useCanvasSave } from '../src/pages/canvas-save.js';

const id = (n: number) => exampleId.slice(0, -1) + n;
const target = { documentId: id(1), artboardId: id(2), revision: 4 };
const layer = (n: number): Layer => ({ id: id(n), parentId: null, name: 'Layer', rotation: 0,
  bounds: { x: 0, y: 0, width: 0.1, height: 0.1 }, content: { kind: 'group' } });
type Sent = { tool: string; revision: number };

/** Render the hook once, then drive the edits the way one screen does before React shows a newer revision. */
function editor(respond: (sent: Sent) => unknown) {
  const sent: Sent[] = [];
  const inputs: unknown[] = [];
  const invoke = async (tool: string, input: unknown) => {
    const call = { tool, revision: (input as Sent).revision };
    sent.push(call);
    inputs.push(input);
    return respond(call);
  };
  const session = { api: createApi(fetch), notice: '', succeeded: false, setNotice: () => undefined, setSuccess: () => undefined, stamp: 0, refresh: () => undefined, invoke };
  const interaction = { selection: [id(3)], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' as const };
  let saving: ReturnType<typeof useCanvasSave> | undefined;
  function Probe() {
    saving = useCanvasSave(session.refresh);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const save = (write: Parameters<NonNullable<typeof saving>['queue']>[1]) => saving!.queue(target, write);
  const saveSelection = saving!.selectionQueue(target, async () => interaction.selection);
  return { sent, inputs, basics: canvasBasics({ session, save, saveSelection }),
    edits: canvasEdits({ session, t: key => key, save, saveSelection, setInteraction: async () => true, marquee: async () => true }) };
}

function server() {
  let revision = 4;
  return (sent: Sent) => {
    if (sent.revision !== revision) return undefined;
    revision++;
    return { id: target.documentId, slug: 'canvas', name: 'Canvas', revision, pages: [] };
  };
}

test('quick canvas edits of any kind are sent one by one, each on the revision before it', async () => {
  const { sent, inputs, basics, edits } = editor(server());
  const results = await Promise.all([basics.flags(layer(3), { hidden: true }), basics.flags(layer(4), { hidden: true }),
    basics.nudge(1, 0), edits.gesture({ kind: 'text', id: id(3), text: 'Hi' }), basics.undo()]);
  assert.deepEqual(sent, [
    { tool: 'canvas.layer.flags', revision: 4 }, { tool: 'canvas.layer.flags', revision: 5 }, { tool: 'canvas.layers.nudge', revision: 6 },
    { tool: 'canvas.layer.text', revision: 7 }, { tool: 'canvas.history.undo', revision: 8 },
  ]);
  assert.deepEqual(inputs, [
    { ...target, id: id(3), hidden: true },
    { ...target, revision: 5, id: id(4), hidden: true },
    { ...target, revision: 6, ids: [id(3)], dx: 1, dy: 0 },
    { ...target, revision: 7, id: id(3), text: 'Hi' },
    { documentId: target.documentId, revision: 8 },
  ]);
  assert.deepEqual(results, [5, 6, 7, 8, 9].map(revision => revision === 8 ? true : ({
    id: target.documentId, slug: 'canvas', name: 'Canvas', revision, pages: [],
  })));
});

test('an edit that fails does not hold up the next one', async () => {
  const accept = server();
  let calls = 0;
  const { sent, inputs, basics } = editor(call => {
    calls++;
    if (calls === 1) throw new Error('Connection lost.');
    return calls === 2 ? undefined : accept(call);
  });
  const lost = basics.flags(layer(3), { hidden: true }), refused = basics.nudge(1, 0), next = basics.flags(layer(4), { hidden: true });
  await assert.rejects(lost, /Connection lost/);
  assert.equal(await refused, undefined);
  assert.deepEqual(await next, { id: target.documentId, slug: 'canvas', name: 'Canvas', revision: 5, pages: [] });
  assert.deepEqual(inputs.at(-1), { ...target, id: id(4), hidden: true });
  assert.deepEqual(sent.map(call => call.revision), [4, 4, 4]);
});

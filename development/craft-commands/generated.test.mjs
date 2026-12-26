import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalog, counts } from './catalog.mjs';
import { runCommand } from './direct.mjs';
import { askedFor, generate, generatedRecipe, readable, replyIds } from './generated.mjs';
import { indexFinal, totals } from './log.mjs';

const context = (command = 'layer.set', relative = false) => ({
  command, relative, ids: { id: 7, layer: 5, clip: 3 }, folders: { input: '/job/input' },
  paths: { input: { 'pattern.png': '/job/input/pattern.png', 'shape.svg': '/job/input/shape.svg' }, output: '/job/output' },
});
const made = (signature, command, relative) => generate(signature, context(command, relative));

test('a signature without required fields gives an empty input', () => {
  assert.deepEqual(made(null), {});
  assert.deepEqual(made('{}'), {});
  assert.deepEqual(made('{layer?, on?: bool (default: toggle), all?: true}'), {});
  assert.deepEqual(made('{id?|name?, comp?|item?, index? | path?}'), {});
  assert.deepEqual(made('{"seed":u32=0,"enabled":bool?=toggle,"closeOriginal":bool=true}'), {});
});

test('required fields take the first choice, the declared type and then the name', () => {
  assert.deepEqual(made('{switch: video|audio|solo, value?}'), { switch: 'video' });
  assert.deepEqual(made('{id?, index}'), { index: 0 });
  assert.deepEqual(made('{id | index}  open the item'), { id: 7 });
  assert.deepEqual(made('{width, height, color, name, visible: bool}'),
    { width: 64, height: 64, color: '#3159a2', name: 'Generated', visible: true });
});

test('reads nested objects and lists, leaving out their optional fields', () => {
  assert.deepEqual(made('{numerator, denominator, source: [sx, sy], selected: [track indices]}'),
    { numerator: 4, denominator: 4, source: [16, 16], selected: [0] });
  assert.deepEqual(made('{source (layer id), target: id}'), { source: 1, target: 1 });
  assert.deepEqual(made('{handles: [{id, which: "in"|"out"}], dx, dy}'), { handles: [{ id: 7, which: 'in' }], dx: 4, dy: 4 });
  assert.deepEqual(made('{bind: {node, param}, default?} returns the binding'), { bind: { node: 1, param: 'Generated' } });
  assert.deepEqual(made('{id, anchors: [[subpath, anchor]…], mode: "set"|"add"|"toggle"}'), { id: 7, anchors: [[0, 0]], mode: 'set' });
  assert.deepEqual(made('{rect [x,y,w,h], items: [id], point}'), { rect: [0, 0, 32, 32], items: [1], point: [16, 16] });
});

test('reads quoted keys, ranges and alternatives between whole objects', () => {
  assert.deepEqual(made('{"filter":"warming85|warmingLBA","color":"#rrggbb","density":0..100=25}'),
    { filter: 'warming85', color: '#3159a2' });
  assert.deepEqual(made('{"clip":id,"edge":"in|out","delta":ticks,"linked":bool?}'), { clip: 3, edge: 'in', delta: 0 });
  assert.deepEqual(made('{"layer":id?,"pencilWidth":1..24}'), { pencilWidth: 1 });
  assert.deepEqual(made('{"hidden":[label_or_hex]}|{"color":label_or_hex,"visible":bool?}'), { hidden: ['#3159a2'] });
});

test('ignores what follows the object, after an arrow, a dash or a colon', () => {
  assert.deepEqual(made('{id} | {all: true} → {cancelled: n} — stops an import'), { id: 7 });
  assert.deepEqual(made('{name} — a text anchor at the cursor'), { name: 'Generated' });
  assert.deepEqual(made('{with}: replace the selected word'), { with: 'Generated' });
  assert.deepEqual(made('{to: index, from?: index (default: the selected one)} moves it'), { to: 0 });
});

test('gives path data, an easing name and a new name where a bare placeholder would be refused', () => {
  assert.deepEqual(made('{d, easing}'), { d: 'M 4 4 L 28 4 L 28 28', easing: 'Linear' });
  assert.deepEqual(made('{name, to}', 'ease.rename'), { name: 'Generated', to: 'Renamed' });
  assert.deepEqual(made('{to}', 'timeline.seek'), { to: 0 });
});

test('reads a generated medium and writes into the job output folder', () => {
  assert.deepEqual(made('{path}', 'file.import'), { path: '/job/input/pattern.png' });
  assert.deepEqual(made('{path (.svg)}', 'file.import'), { path: '/job/input/shape.svg' });
  assert.deepEqual(made('{path (.png or .apng), from?}', 'file.exportMovie'), { path: '/job/output/generated.png' });
  assert.deepEqual(made('{path} — the current brush as a .tcbrush file', 'brush.preset.save'), { path: '/job/output/generated.tcbrush' });
  assert.deepEqual(made('{color: #RRGGBB | at: [x, y], from: [r, c]}'), { color: '#3159a2', from: [0, 0] });
  assert.deepEqual(made('{"action":name|index,"name": colour group}'), { action: 'Generated', name: 'Generated' });
  assert.deepEqual(made('{paths: [path…]}', 'file.import'), { paths: ['/job/input/pattern.png'] });
  assert.deepEqual(made('{path, folder}', 'file.save', true), { path: 'generated.png', folder: '.' });
});

test('fills the required properties of a JSON Schema signature', () => {
  const schema = { type: 'object', required: ['doc', 'pages', 'mode', 'dpi'], properties: {
    doc: { type: 'integer', minimum: 1 }, pages: { type: 'array', minItems: 1, items: { type: 'integer', minimum: 1 } },
    mode: { type: 'string', enum: ['off', 'on'] }, dpi: { type: 'number', minimum: 72 }, note: { type: 'string' },
  } };
  assert.deepEqual(made(schema), { doc: 7, pages: [1], mode: 'off', dpi: 72 });
});

test('records a signature which is not an object and sends an empty input', () => {
  assert.equal(readable('name, visible, locked, opacity'), false);
  assert.deepEqual(made('as graphics.template.export'), {});
  assert.equal(readable('Params: {x, y} normalized image coords'), true);
});

test('takes identifiers from the setup reply', () => {
  assert.deepEqual(replyIds(4), { id: 4 });
  assert.deepEqual(replyIds({ layer: { id: 9 }, clips: [{ id: 'c1' }] }), { id: 9, layer: 9, clip: 'c1' });
  assert.deepEqual(replyIds(undefined), {});
});

const engine = reply => async ({ observeRequest, observeReply }, body) => {
  let id = 0;
  return body({
    folders: { input: '/job/input' }, paths: { output: '/job/output' },
    command: (command, params) => ({ command, params }),
    ping: async () => reply.ping(observeReply),
    invoke: async () => {
      observeRequest(++id);
      return reply.command(observeReply);
    },
  });
};
const answers = envelope => observe => {
  observe(JSON.stringify(envelope));
  return '{}';
};
const rejects = (message, envelope) => observe => {
  if (envelope) observe(JSON.stringify(envelope));
  throw new Error(message);
};
const run = (command, ping = answers({ result: {} })) =>
  runCommand({ run: engine({ command, ping }), engine: 'filmcraft' }, 'layer.set', generatedRecipe('layer.set', '{layer}', { setup: () => 5 }));

test('a generated pass is unchecked and a clear refusal is neither a pass nor a fault', async () => {
  const passed = await run(answers({ result: {} }));
  const refused = await run(rejects('No such layer.', { result: { isError: true } }));
  assert.deepEqual([passed.ran, passed.checked, passed.fault, passed.inputSource], ['passed', 'not-checked', null, 'generated']);
  assert.deepEqual([refused.ran, refused.fault, refused.reason], ['refused', null, 'No such layer.']);
  for (const row of [passed, refused]) assert.equal(indexFinal([row], ['layer.set']).seen.size, 1);
  const counted = totals([passed, refused]);
  assert.deepEqual([counted.generated, counted.passedUnchecked, counted.refused, counted.engine], [2, 1, 1, 0]);
  assert.throws(() => indexFinal([{ ...refused, inputSource: 'reviewed' }], ['layer.set']), /Invalid outcome/);
  const never = await run(rejects('`layer.set` with host paths is disabled for automation', { result: { isError: true } }));
  assert.deepEqual([never.ran, never.fault, never.checked], ['unavailable', null, 'not-checked']);
  assert.equal(totals([never]).unavailable, 1);
  assert.equal(indexFinal([{ ...never, inputSource: 'reviewed' }], ['layer.set']).seen.size, 1);
  assert.throws(() => indexFinal([{ ...passed, checked: 'confirmed' }], ['layer.set']), /Invalid outcome/);
});

test('a crash, a hang, an internal error, a panic or a lost session is an engine failure', async () => {
  const rows = [
    await run(rejects('filmcraft closed its session before answering.')),
    await run(rejects('filmcraft sent a line that is not JSON-RPC.')),
    await run(rejects('Internal error.', { error: { code: -32603 } })),
    await run(rejects('the command panicked at layer.rs', { result: { isError: true } })),
    await run(answers({ result: {} }), rejects('filmcraft took too long.')),
  ];
  for (const row of rows) assert.deepEqual([row.ran, row.fault], ['failed', 'engine']);
  const alive = await run(answers({ result: {} }), rejects('Method not found', { error: { code: -32601 } }));
  assert.equal(alive.ran, 'passed');
});

test('every pinned command has a reviewed recipe, a recorded skip or a generated input', async () => {
  for (const name of Object.keys(counts)) {
    const { ids, signatures } = await catalog(name);
    const { commands, skips = {}, ordinary } = await import('./inputs/' + name + '.mjs');
    assert.equal(typeof ordinary.setup, 'function', name);
    for (const id of ids.filter(id => !Object.hasOwn(commands, id) && !Object.hasOwn(skips, id))) {
      const input = generate(signatures[id], context(id));
      assert.equal(Object.getPrototypeOf(input), Object.prototype, name + ' ' + id);
      assert.deepEqual(generate(signatures[id], context(id)), input, name + ' ' + id);
      const unread = !readable(signatures[id]);
      assert.equal(unread && signatures[id].trim().startsWith('{'), false, name + ' ' + id);
    }
  }
});

test('follows the declared form of a field', () => {
  assert.deepEqual(made('{index | indices: [index…], dx}'), { indices: [0], dx: 4 });
  assert.deepEqual(made('{"color":"#rrggbb"|"#rrggbbaa"|[r,g,b,a?]}'), { color: '#3159a2' });
  assert.deepEqual(made('{"label":"preset|#RRGGBB"}'), { label: '#3159a2' });
  assert.deepEqual(made('{delta: ticks|"deltaFrames":i64, dir: 1|-1, camera: 1..16, page: 1-based}'),
    { delta: 0, dir: 1, camera: 1, page: 1 });
  assert.deepEqual(made('{from: str, to: str, pos: pt, kernel: int[3], curveSplits: [25,50,75]}'),
    { from: 'Generated', to: 'Generated', pos: 1, kernel: [0, 0, 0], curveSplits: [25, 50, 75] });
  assert.deepEqual(made('{from: rect, to: rect}'), { from: [0, 0, 32, 32], to: [0, 0, 64, 64] });
  assert.deepEqual(made('{start: [x, y], end: [x, y]}'), { start: [4, 4], end: [28, 28] });
});

test('a vector path inside the document is not given a file', () => {
  assert.deepEqual(made('{subpath: i, id: path}'), { subpath: 0, id: 7 });
  assert.deepEqual(made('{effect: path sublayer id, index: path index}'), { effect: 1, index: 0 });
});

test('fills the optional field which a refusal names first, under the name it uses', () => {
  const signature = '{to?: index, by?: n, name? | names?: [name…]} — moves it';
  const ask = (reason, sent = {}) => askedFor(signature, { command: 'item.move', reason, sent });
  assert.equal(ask('item.move: give `by` or `to`'), 'by');
  assert.equal(ask('item.move: give `names`'), 'names');
  assert.equal(ask('give `by` or `to`', { by: 1 }), 'to');
  assert.equal(ask('nothing to move by this much'), undefined);
  assert.deepEqual(generate(signature, { ...context('item.move'), asked: ['names'] }), { names: ['Generated'] });
  const schema = { properties: { every: { type: 'integer', minimum: 1 } }, required: [] };
  assert.equal(askedFor(schema, { command: 'page.split', reason: 'pass exactly one of every or before', sent: {} }), 'every');
  assert.deepEqual(generate(schema, { ...context('page.split'), asked: ['every'] }), { every: 1 });
});


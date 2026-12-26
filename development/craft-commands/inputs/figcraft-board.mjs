// Reviewed FigCraft board commands, each on the board item it needs.
import { pixel } from '../values.mjs';
import { becomes, call, on } from './common.mjs';

const made = async (context, command, params) => (await call(context, command, params)).id;

async function stickies(context) {
  await call(context, 'file.newBoard', {});
  const first = await made(context, 'board.sticky', { x: 40, y: 40, text: 'First' });
  const second = await made(context, 'board.sticky', { x: 360, y: 40, text: 'Second' });
  return { first, second };
}

const beside = (command, params) => async context => {
  const ids = await stickies(context);
  return { ...ids, id: await made(context, command, params) };
};
const shape = beside('board.shape', { shape: 'rectangle', x: 40, y: 320, width: 200, text: 'Sample' });
const code = beside('board.codeBlock', { x: 40, y: 320 });
const table = beside('board.table', { rows: 2, columns: 2, x: 40, y: 320 });
const tape = beside('board.tape', { x1: 40, y1: 320, x2: 360, y2: 320 });
const link = beside('board.link', { url: 'https://example.com', x: 40, y: 320 });

async function connector(context, params = {}) {
  const ids = await stickies(context);
  return { ...ids, id: await made(context, 'board.connector', { from: ids.first, to: ids.second, ...params }) };
}

async function bent(context) {
  const ids = await connector(context, { style: 'straight' });
  await call(context, 'board.reshape', { id: ids.id, portion: 0, x: 200, y: 220 });
  return ids;
}

async function stack(context) {
  const ids = await stickies(context);
  return { ...ids, id: await made(context, 'board.stack', { ids: [ids.first, ids.second] }) };
}

async function mindMap(context) {
  await call(context, 'file.newBoard', {});
  const map = await call(context, 'board.mindMap', { x: 40, y: 200, text: 'Topic', children: ['One', 'Two'] });
  const [one, two] = map.children.map(child => child.id);
  return { id: map.id, one, two };
}

async function pictured(context) {
  const ids = await mindMap(context);
  await call(context, 'board.mindMapImage', { id: ids.id, data: pixel });
  return ids;
}

// Whether the document shows a colour anywhere: a board shape paints a child of the layer it names.
const painted = color => ({ read: 'inspect.designContext', params: { scope: 'document', depth: 4 }, pick: reply => JSON.stringify(reply).includes(color) });
const flowchart = 'flowchart TD\n  A[Start] --> B[End]';

export const board = {
  'board.connector': on(stickies, ids => ({ from: ids.first, to: ids.second })),
  'board.fitShape': on(shape, ids => ({ ids: [ids.id] })),
  'board.ink': on(stickies, { points: [[40, 320], [120, 380], [200, 320]] }),
  'board.label': on(connector, ids => ({ id: ids.id, text: 'Sample label' })),
  'board.link': on(stickies, { url: 'https://example.com' }),
  'board.mermaid': on(stickies, { source: flowchart, x: 40, y: 320 }),
  'board.mindMapAdd': on(mindMap, ids => ({ id: ids.id })),
  'board.mindMapFold': on(mindMap, ids => ({ id: ids.id })),
  'board.mindMapImage': on(mindMap, ids => ({ id: ids.id, data: pixel })),
  'board.mindMapLayout': on(mindMap, ids => ({ id: ids.id, layout: 'down' })),
  'board.mindMapMove': on(mindMap, ids => ({ id: ids.two, parent: ids.one })),
  'board.mindMapOutline': on(mindMap, ids => ({ id: ids.id })),
  'board.mindMapPaste': on(mindMap, ids => ({ id: ids.id, text: 'Three\nFour' })),
  'board.mindMapRemoveImage': on(pictured, ids => ({ id: ids.id })),
  'board.reattach': on(async context => {
    const ids = await connector(context);
    const target = await made(context, 'board.shape', { x: 40, y: 320 });
    return { ...ids, target };
  }, ids => ({ id: ids.id, end: 'to', target: ids.target })),
  'board.removeBend': on(bent, ids => ({ id: ids.id })),
  'board.reshape': on(connector, ids => ({ id: ids.id, portion: 0, x: 200, y: 220 })),
  'board.setLanguage': on(code, ids => ({ id: ids.id, language: 'rust' })),
  'board.setStyle': on(shape, ids => ({ ids: [ids.id], fontSize: 24 })),
  'board.setTapePattern': on(tape, ids => ({ ids: [ids.id], pattern: 'dots' })),
  'board.spreadStack': on(stack, ids => ({ id: ids.id })),
  'board.stack': on(stickies, ids => ({ ids: [ids.first, ids.second] })),
  'board.stackLayout': on(stack, ids => ({ id: ids.id, layout: 'fan' })),
  'board.sticker': on(stickies, { name: 'smile', x: 200, y: 320 }),
  'board.tableEdit': on(table, ids => ({ id: ids.id, action: 'addRow' })),
  'board.tape': on(stickies, { x1: 40, y1: 320, x2: 360, y2: 320 }),
  'board.template': on(stickies, { name: 'kanban' }),
  'board.openLink': on(link, ids => ({ id: ids.id })),
  'board.setColor': on(shape, ids => ({ ids: [ids.id], color: '#ff0000' }),
    becomes(painted('#FF0000'), true)),
};

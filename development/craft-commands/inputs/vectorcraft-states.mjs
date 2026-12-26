// Reviewed preparations for generated VectorCraft inputs, chosen by the engine's own refusal.
import { pixel } from '../values.mjs';
import { call, play } from './common.mjs';

const named = { name: 'Generated' };
const second = { x: 20, y: 4, width: 10, height: 10 };
const shapesDrawn = rect => async context => {
  const { id } = await call(context, 'shape.rectangle', rect);
  await call(context, 'shape.ellipse', second);
  await call(context, 'select.all');
  return { id };
};
const lettering = async context => {
  const made = await call(context, 'text.create', { x: 4, y: 24, text: 'Sample' });
  await call(context, 'select.all');
  // A font warning beside the reply leaves it as text rather than an object.
  const id = made?.id ?? Number(/"id":\s*(\d+)/u.exec(String(made))?.[1]);
  return Number.isInteger(id) ? { id } : undefined;
};

const third = { x: 34, y: 4, width: 10, height: 10 };
// Two selected shapes, then what the command needs made of them.
const drawn = (rect, ...steps) => async context => {
  const ids = await shapesDrawn(rect)(context);
  await play(...steps)(context);
  return ids;
};
const made = (rect, command, params = {}) => async context => {
  await shapesDrawn(rect)(context);
  return call(context, command, params);
};
const symbol = rect => async context => {
  await shapesDrawn(rect)(context);
  await call(context, 'symbol.new', named);
  return call(context, 'symbol.place', named);
};
const anchored = async context => {
  const { id } = await call(context, 'shape.polygon', { cx: 16, cy: 16, radius: 10, sides: 6 });
  await call(context, 'select.anchors', { id, anchors: [[0, 1]], mode: 'set' });
  return { id };
};
const traced = async context => {
  await call(context, 'file.place', { name: 'dot.png', dataBase64: pixel, link: false });
  return call(context, 'imageTrace.make', {});
};
const graph = [['graph.create', { type: 'column', x: 4, y: 40, width: 40, height: 30 }]];
const grouped = [['library.create', named], ['library.createGroup', named]];
const presets = ['flattener', 'pdf', 'perspective', 'print', 'imageTrace', 'webExport']
  .map(kind => [kind + (kind === 'pdf' ? '.preset' : '.presets') + '.save', named]);

/** `rect` is the sample rectangle of the reviewed recipes. */
export const statesFor = rect => [
  { when: /no text objects|select a text object|is not text/u, steps: lettering },
  { when: /select at least two objects/u, steps: shapesDrawn(rect) },
  { when: /there is no library/u, steps: [['library.create', named]] },
  { when: /the library has no group/u, steps: grouped },
  { when: /is not a path/u, steps: [['shape.line', { x1: 2, y1: 2, x2: 30, y2: 30 }]] },
  { when: /no brush named/u, steps: [['brush.new', { type: 'calligraphic', ...named }]] },
  { when: /no style `/u, steps: [['shape.rectangle', rect], ['charStyle.new', named], ['paraStyle.new', named],
    ['graphicStyle.new', named]] },
  { when: /no graphic style/u, steps: drawn(rect, ['graphicStyle.new', named]) },
  { when: /no symbol named|document has no symbols|no symbol instances selected/u, steps: symbol(rect) },
  { when: /select a graph/u, steps: graph },
  { when: /opacity mask/u, steps: drawn(rect, ['transparency.makeOpacityMask', {}]) },
  { when: /select an envelope/u, steps: made(rect, 'object.envelope.makeWithWarp') },
  { when: /not a gradient mesh or mesh envelope/u, steps: made(rect, 'object.mesh.create') },
  { when: /no slice selected/u, steps: made(rect, 'object.slice.make') },
  { when: /select a repeat/u, steps: made(rect, 'object.repeat.radial') },
  { when: /select one Repeater/u, steps: made(rect, 'object.repeater.make') },
  { when: /select a Live Paint group/u, steps: made(rect, 'livePaint.make') },
  { when: /select an Image Trace object/u, steps: traced },
  { when: /not in pattern editing mode/u, steps: drawn(rect, ['object.pattern.make', named], ['object.pattern.edit', named]) },
  { when: /no pattern /u, steps: drawn(rect, ['object.pattern.make', named]) },
  { when: /no anchor points selected/u, steps: anchored },
  { when: /no dataset named/u, steps: [['dataset.new', named]] },
  { when: /no colour group/u, steps: [['swatch.newGroup', { ...named, colors: ['#3159a2'] }]] },
  { when: /no saved preset/u, steps: presets },
  { when: /select a blend/u, steps: made(rect, 'object.blend.make') },
  { when: /select an image/u, steps: [['file.place', { name: 'dot.png', dataBase64: pixel, link: false }]] },
  { when: /no swatch `/u, steps: [['swatch.new', { ...named, color: '#3159a2' }]] },
  { when: /at least three objects/u, steps: drawn(rect, ['shape.rectangle', third], ['select.all', {}]) },
  { when: /clipboard is empty/u, steps: drawn(rect, ['edit.copy', {}]) },
];

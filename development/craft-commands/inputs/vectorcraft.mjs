import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { pixel } from '../values.mjs';
import { call, contains, file, inputs, output, pdf, png, project, svg } from './common.mjs';

export const media = ['shape.svg'];
export const skips = { 'app.quit': 'Would close the engine process.' };
const source = ({ session }) => ({ path: session.paths.input['shape.svg'] });
const setup = context => call(context, 'document.open', source(context));
const rect = { x: 4, y: 4, width: 12, height: 14, radius: 2 };
const layer = { name: 'Sample Layer' };
const board = { x: 48, y: 0, width: 32, height: 32, name: 'Second Board' };
const select = async context => { await setup(context); await call(context, 'select.all'); };
const boards = async context => { await setup(context); await call(context, 'artboard.new', board); };
const layers = async context => { await setup(context); await call(context, 'layer.new', layer); };
const inspect = inspectCommand('document.inspect', { depth: 4, childLimit: 80 });
const onDoc = params => ({ setup, params });
const onArt = params => ({ setup: select, params });
const save = context => ({ path: output(context.session, 'audit.vectorcraft'), format: 'vectorcraft' });
const saved = { setup, params: save, files: file('audit.vectorcraft', project) };
const exportDoc = (format, mime) => ({
  setup, params: context => ({ path: output(context.session, 'audit.' + format), format, ...(format === 'png' ? { scale: 1 } : {}) }),
  files: file('audit.' + format, mime),
});

export function controls(path) {
  return {
    wrongType: { ...wrongType('shape.rectangle', rect), setup,
      bad: session => session.command('shape.rectangle', { ...rect, width: 'wide' }) },
    outside: outsideFile({ command: 'document.save', setup, args: save }, path + '.vectorcraft'),
  };
}
const reads = inputs(`
  assets.list brush.list dataset.list document.exportPresets.list document.exportSettings document.formats document.info
  document.inspect document.json document.pdfSettings document.rasterEffectsSettings document.rulerOrigin document.svgSource
  effect.list guide.list
`);

export const commands = {
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup }])),
  'document.open': { params: source },
  'document.export': exportDoc('png', png),
  'document.exportPdf': exportDoc('pdf', pdf),
  'file.export': exportDoc('svg', svg),
  'document.save': saved, 'file.save': saved, 'file.saveAs': saved,
  'file.new': { params: { name: 'Audit Drawing', width: 64, height: 64, units: 'Points' } },
  'file.open': { params: source },
  'file.info': onDoc({ title: 'Audit Drawing', description: 'Generated rectangle' }),
  'document.setUnits': onDoc({ units: 'Millimeters' }),
  'document.setRulerOrigin': onDoc({ x: 2, y: 3 }),
  'document.resetRulerOrigin': { setup: async context => { await setup(context); await call(context, 'document.setRulerOrigin', { x: 2, y: 3 }); } },
  'artboard.new': { ...onDoc(board), inspection: inspect, compare: context => contains(context, board.name) },
  'artboard.delete': { setup: boards, params: { index: 1 } },
  'artboard.duplicate': onDoc({ index: 0, side: 'right', art: true }),
  'artboard.rename': onDoc({ index: 0, name: 'Sample Board' }),
  'artboard.selectAll': { setup: boards },
  'layer.new': { ...onDoc(layer), inspection: inspect, compare: context => contains(context, layer.name) },
  'layer.newSublayer': { setup: layers, params: { name: 'Detail Layer' } },
  'layer.setProps': { setup: layers, params: { visible: false, name: 'Hidden Layer' } },
  'layer.duplicate': { setup: layers },
  'select.all': onDoc({}),
  'select.allOnArtboard': onDoc({ artboard: 0 }),
  'select.none': onArt({}),
  'shape.rectangle': onDoc(rect),
  'shape.ellipse': onDoc({ x: 8, y: 4, width: 16, height: 20 }),
  'shape.polygon': onDoc({ cx: 16, cy: 16, radius: 10, sides: 6 }),
  'shape.star': onDoc({ cx: 16, cy: 16, radius1: 10, radius2: 5, points: 5 }),
  'shape.rectangularGrid': onDoc({ x: 4, y: 4, width: 24, height: 24, rows: 3, columns: 3 }),
  'object.move': onArt({ dx: 4, dy: 3 }),
  'object.rotate': onArt({ angle: 18 }),
  'object.scale': onArt({ sx: 80, sy: 110 }),
  'object.transform': onArt({ matrix: [1, 0, 0, 1, 4, 3] }),
  'edit.copy': onArt({}), 'edit.cut': onArt({}), 'edit.clear': onArt({}),
  'edit.pasteInPlace': { setup: async context => { await select(context); await call(context, 'edit.copy'); } },
  'edit.undo': { setup: layers },
  'edit.redo': { setup: async context => { await layers(context); await call(context, 'edit.undo'); } },
};

const selected = params => ({ steps: [{ command: 'select.all', params: {} }, { command: 'object.move', params }] });
export const studio = {
  namespace: 'vector', source: 'shape.svg', options: { format: 'svg' },
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.svg',
  open: async (context, path) => { await call(context, 'document.open', { path }); },
  cases: {
    'document.export': { tool: 'vector.export', input: { format: 'png', scale: 1 } },
    'object.move': selected({ dx: 4, dy: 3 }),
    ...Object.fromEntries([
      'document.inspect', 'document.info', 'document.setUnits', 'document.setRulerOrigin', 'artboard.new', 'artboard.rename',
      'layer.new', 'select.all', 'select.allOnArtboard', 'shape.rectangle', 'shape.ellipse', 'shape.polygon',
      'shape.star', 'shape.rectangularGrid', 'guide.list', 'brush.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: select };

const star = { name: 'Generated' };
const shapesDrawn = async context => {
  const { id } = await call(context, 'shape.rectangle', rect);
  await call(context, 'shape.ellipse', { x: 20, y: 4, width: 10, height: 10 });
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

/** What a refused generated command is given to work on. */
export const states = [
  { when: /no text objects|select a text object|is not text/u, steps: lettering },
  { when: /select at least two objects/u, steps: shapesDrawn },
  { when: /there is no library/u, steps: [['library.create', { name: 'Generated' }]] },
  { when: /is not a path/u, steps: [['shape.line', { x1: 2, y1: 2, x2: 30, y2: 30 }]] },
  { when: /no brush named/u, steps: [['brush.new', { type: 'calligraphic', ...star }]] },
  { when: /no style `/u, steps: [['shape.rectangle', rect], ['charStyle.new', star], ['paraStyle.new', star],
    ['graphicStyle.new', star]] },
  { when: /select a blend/u, steps: async context => {
    await shapesDrawn(context);
    return call(context, 'object.blend.make', {});
  } },
  { when: /select an image/u, steps: [['file.place', { name: 'dot.png', dataBase64: pixel, link: false }]] },
  { when: /no swatch `/u, steps: [['swatch.new', { ...star, color: '#3159a2' }]] },
  { when: /clipboard is empty/u, steps: async context => {
    await shapesDrawn(context);
    await call(context, 'edit.copy');
  } },
];

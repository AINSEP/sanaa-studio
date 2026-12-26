import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, output, play, png, project } from './common.mjs';
import { board } from './figcraft-board.mjs';
import { files, images, layers, motion, others, records, tabGroups, texts, vectors } from './figcraft-canvas.mjs';
import { components, libraries, prototypes, styles } from './figcraft-design.mjs';
export { states } from './figcraft-states.mjs';

export const media = ['pattern.png', 'shape.svg', 'rag.ogg'];

const document = { name: 'Audit Vectors' };
const rect = { x: 12, y: 12, width: 64, height: 48, name: 'Sample Rectangle', props: { fill: '#40609c' } };
const setup = play(['file.new', document]);
const rectangle = play(['file.new', document], ['shape.rectangle', rect]);
const page = play(['file.new', document], ['page.add', { name: 'Audit Page' }]);
const save = context => ({ path: output(context.session, 'audit.figcraft') });
const inspect = inspectCommand('inspect.designContext', { scope: 'document', depth: 4, maxNodes: 80 });
const onDoc = params => ({ setup, params });
const onRect = params => ({ setup: rectangle, params });
const onPage = params => ({ setup: page, params });
const saved = { setup: rectangle, params: save, files: file('audit.figcraft', project) };
const render = (format, mime) => ({
  setup: rectangle, params: context => ({ path: output(context.session, 'audit.' + format), format, scale: 1 }),
  files: file('audit.' + format, mime),
});

export function controls(path) {
  return {
    wrongType: { ...wrongType('page.add', { name: 'Sample Page' }), setup },
    outside: outsideFile({ command: 'file.saveAs', setup: rectangle, args: save }, path + '.figcraft'),
  };
}

const reads = inputs(`
  annotation.list branch.list comment.list component.list doc.list inspect.designContext page.list responsive.list
  style.list template.list version.list
`);
export const commands = {
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup: rectangle }])),
  'file.new': { params: document },
  'file.rename': onDoc({ name: 'Revised Vectors' }),
  'file.save': saved, 'file.saveAs': saved,
  'file.export': { ...render('png', png), retry: { setup: async context => {
    await rectangle(context);
    await call(context, 'select.none');
  } } },
  'file.colorProfile': onDoc({}),
  'file.fontReport': onDoc({}),
  'page.add': { ...onDoc({ name: 'Audit Page' }), inspection: inspect, compare: context => contains(context, 'Audit Page') },
  'page.duplicate': onPage({}),
  'page.delete': onPage({}),
  'page.move': onPage({ index: 0 }),
  'page.rename': onPage({ name: 'Revised Page' }),
  'page.select': onPage({ index: 0 }),
  'page.setBackground': onPage({ color: '#e5e9f1' }),
  'shape.rectangle': { ...onDoc(rect), inspection: inspect, compare: context => contains(context, rect.name) },
  'shape.ellipse': onRect({ x: 24, y: 24, width: 32, height: 20, name: 'Sample Ellipse', props: { fill: '#faa250' } }),
  'shape.polygon': onRect({ x: 20, y: 20, width: 28, height: 36, props: { pointCount: 6 } }),
  'shape.star': onRect({ x: 20, y: 20, width: 28, height: 36, props: { pointCount: 5, innerRadius: 0.5 } }),
  'shape.line': onRect({ x: 30, y: 30, width: 36, props: { rotation: 15 } }),
  'node.get': { setup: rectangle, params: ({ setup: node }) => ({ id: node.id, depth: 0 }) },
  'object.rename': onRect({ name: 'Renamed Shape' }),
  'object.group': { setup: async context => {
    await rectangle(context);
    await call(context, 'shape.ellipse', { x: 24, y: 24, width: 32, height: 20 });
    await call(context, 'select.all');
  }, params: { name: 'Sample Group' } },
  ...Object.fromEntries(Object.entries(inputs(`
    edit.copy edit.cut edit.delete edit.duplicate edit.undo object.flipH object.flipV object.rotate180 object.rotateLeft object.rotateRight
    object.toggleLock object.toggleVisible select.all select.none select.inverse
  `)).map(([id, recipe]) => [id, { ...recipe, setup: rectangle }])),
  ...board, ...components, ...libraries, ...styles, ...prototypes, ...layers, ...vectors, ...motion, ...texts, ...images,
  ...files, ...records, ...tabGroups, ...others,
};
// The saved source opens with nothing selected, so these select it first.
const selected = id => [id, { steps: [{ command: 'select.all', params: {} }, { command: id, params: commands[id].params }] }];
export const studio = {
  namespace: 'fig',
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.figcraft',
  open: (context, path) => call(context, 'file.open', { path }).then(() => undefined),
  sourceDocument: { sourceRecipe: rectangle, save: context => ({ command: 'file.saveAs', params: save(context), file: 'audit.figcraft' }), mime: project },
  cases: {
    'file.export': { tool: 'fig.export', input: { format: 'png', scale: 1 } },
    ...Object.fromEntries([
      'inspect.designContext',
      'page.list', 'page.add', 'page.setBackground', 'shape.rectangle', 'shape.ellipse', 'shape.line', 'shape.polygon',
      'select.all', 'component.list', 'style.list',
    ].map(id => [id, commands[id]])),
    ...Object.fromEntries(['object.rename', 'object.flipH', 'object.flipV', 'object.rotate180', 'object.toggleLock'].map(selected)),
  },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: rectangle };

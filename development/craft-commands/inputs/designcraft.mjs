import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, output, pdf } from './common.mjs';

export const media = ['page.idml'];
const source = ({ session }) => ({ path: session.paths.input['page.idml'] });
const setup = context => call(context, 'file.open', source(context));
const addedLayer = async context => {
  await setup(context);
  return call(context, 'layer.new', { name: 'Audit Layer' });
};
const save = context => ({ path: output(context.session, 'audit.designcraft') });
const draw = params => ({ setup, params });
const inspect = inspectCommand('document.inspect');
const native = 'application/vnd.designcraft+zip';
export function controls(path) {
  return {
    wrongType: { ...wrongType('layer.new', { name: 'Audit Layer' }), setup },
    outside: outsideFile({ command: 'file.saveAs', setup, args: save }, path + '.designcraft'),
  };
}
const reads = inputs(`
  anchor.list anchored.list article.list bookmark.list changes.list condition.list conveyor.list document.history
  document.history.states document.inspect document.list file.idmlLosses file.info.get file.presets file.recentFiles
  font.list footnote.list form.list guide.list hyperlink.list hyphenation.list index.list ink.list
`);
const saved = { setup, params: save, files: file('audit.designcraft', native) };

export const commands = {
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup }])),
  'file.open': { params: source },
  'file.new': { params: { preset: 'A4', units: 'points' } },
  'file.save': saved, 'file.saveAs': saved, 'file.saveACopy': saved,
  'file.exportPdf': { setup, params: context => ({ path: output(context.session, 'audit.pdf'), pages: [1] }), files: file('audit.pdf', pdf) },
  // With no path the engine returns the PDF inline, on a line longer than Studio reads.
  'file.printBooklet': { setup, params: context => ({ path: output(context.session, 'booklet.pdf') }),
    files: file('booklet.pdf', pdf) },
  'file.info': draw({ documentTitle: 'Audit Page', description: 'Generated page', keywords: ['sample'] }),
  'document.preferences': draw({ horizontalUnits: 'points', verticalUnits: 'points', keyboardIncrement: 2 }),
  'edit.selectAll': draw({}), 'edit.deselectAll': draw({}),
  'layer.new': { ...draw({ name: 'Audit Layer' }), inspection: inspect, compare: context => contains(context, 'Audit Layer') },
  'layer.activate': { setup: addedLayer, params: ({ setup: layer }) => ({ id: layer.id }) },
  'layer.duplicate': { setup: addedLayer, params: ({ setup: layer }) => ({ id: layer.id }) },
  'layer.delete': { setup: addedLayer, params: ({ setup: layer }) => ({ id: layer.id }) },
  'edit.undo': { setup: addedLayer },
  'edit.redo': { setup: async context => { await addedLayer(context); await call(context, 'edit.undo'); } },
  'condition.new': draw({ name: 'Proof', color: [32, 96, 160], visible: true }),
  'swatch.addColorTheme': draw({ colors: ['#1d5d87', '#e7b561', '#314567'], name: 'Proof Colors' }),
  'swatch.newColorGroup': draw({ name: 'Proof Colors' }),
};
export const studio = {
  namespace: 'design', source: 'page.idml',
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.idml',
  open: (context, path) => call(context, 'file.open', { path }).then(() => undefined),
  cases: {
    'file.exportPdf': { tool: 'design.export', input: { format: 'pdf', pages: [1] } },
    ...Object.fromEntries([
      'document.inspect', 'document.preferences', 'document.list', 'file.info', 'file.info.get', 'layer.new',
      'condition.new', 'swatch.addColorTheme', 'swatch.newColorGroup', 'edit.selectAll', 'font.list', 'guide.list',
      'ink.list', 'index.list', 'anchor.list', 'conveyor.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: addedLayer };

async function box(context, content) {
  const { id } = await call(context, 'frame.create', { rect: [50, 50, 250, 200], content });
  await call(context, 'selection.set', { ids: [id] });
  return { id, frame: id };
}
const object = context => box(context, 'graphic');
const textFrame = context => box(context, 'text');
const typing = async context => {
  const made = await textFrame(context);
  await call(context, 'text.placeCaret', { frame: made.id, point: [60, 60] });
  await call(context, 'text.insert', { text: 'Sample words to work on' });
  return made;
};
const styleKinds = ['character', 'paragraph', 'object', 'cell', 'table'];

/** What a refused generated command is given to work on. */
export const states = [
  { when: /insertion point in a table|not in a table cell/u, steps: async context => {
    await typing(context);
    await call(context, 'table.insert', { rows: 3, cols: 3 });
  } },
  { when: /select text or a text frame|no text insertion point|no such story/u, steps: typing },
  { when: /not a text frame/u, steps: textFrame },
  { when: /nothing selected|no such item/u, steps: object },
  { when: /no book open/u, steps: async context => {
    await call(context, 'book.new', { path: output(context.session, 'audit.dcbook') });
  } },
  { when: /no library open/u, steps: [['library.new', {}]] },
  { when: /no style `/u, steps: styleKinds.map(kind => ['style.' + kind + '.create', { name: 'Generated' }]) },
  { when: /no article `/u, steps: async context => {
    await object(context);
    await call(context, 'article.new', { name: 'Generated' });
  } },
];

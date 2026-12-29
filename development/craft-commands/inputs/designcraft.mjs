import { outsideFile, wrongType } from '../control.mjs';
import { reading } from '../attempt.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, gains, inputs, on, output, pdf, readable } from './common.mjs';
import { reviewed } from './designcraft-reviewed.mjs';
import { openBook, statesFor } from './designcraft-states.mjs';

export const media = ['page.idml', 'pattern.png'];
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

function book(context) { return output(context.session, 'audit.dcbook'); }
function bookSource(context) { return output(context.session, 'audit.dcf'); }
const bookPath = context => ({ path: book(context) });
const withBook = async context => {
  await setup(context);
  await openBook(book, bookSource)(context);
};
const emptyBook = context => call(context, 'book.new', bookPath(context));
const reopenBook = async context => {
  await emptyBook(context);
  await call(context, 'book.close');
  return readable(context, book(context));
};
const chapterPath = async context => {
  const { path } = await call(context, 'file.save', { path: output(context.session, 'chapter.dcf') });
  return readable(context, path);
};
const secondChapter = async context => {
  await withBook(context);
  await call(context, 'book.add', { path: await chapterPath(context) });
};
const layers = async context => {
  const first = await addedLayer(context);
  const second = await call(context, 'layer.new', { name: 'Second Layer' });
  return [first.id, second.id];
};

export const commands = {
  ...reviewed,
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup }])),
  'file.open': { params: source },
  'file.new': { params: { preset: 'A4', units: 'points' } },
  'file.save': saved, 'file.saveAs': saved, 'file.saveACopy': saved,
  'file.exportPdf': { setup, params: context => ({ path: output(context.session, 'audit.pdf'), pages: [1] }), files: file('audit.pdf', pdf) },
  // With no path the engine returns the PDF inline, on a line longer than Studio reads.
  'file.printBooklet': { setup, params: context => ({ path: output(context.session, 'booklet.pdf') }),
    files: file('booklet.pdf', pdf) },
  'book.new': { params: bookPath },
  'book.open': on(reopenBook, path => ({ path })),
  'book.add': on(async context => { await withBook(context); return chapterPath(context); }, path => ({ path })),
  'book.close': on(withBook),
  'book.move': on(secondChapter, { from: 1, to: 0 }),
  'book.openDocument': on(withBook, { index: 0 }),
  'book.remove': on(secondChapter, { index: 1 }),
  'book.styleSource': on(secondChapter, { index: 1 }),
  'book.exportPdf': { setup: withBook,
    params: context => ({ path: output(context.session, 'book.pdf') }),
    files: file('book.pdf', pdf) },
  // With no dir the engine returns each file's bytes inline, on a line longer than Studio reads.
  'file.exportBatch': { setup, params: context => ({
    job: { versions: [{ name: 'Proof', format: 'pdf' }], fileName: 'batch', folders: false }, dir: context.session.paths.output,
  }), files: file('batch.pdf', pdf) },
  'file.info': draw({ documentTitle: 'Audit Page', description: 'Generated page', keywords: ['sample'] }),
  'document.preferences': draw({ horizontalUnits: 'points', verticalUnits: 'points', keyboardIncrement: 2 }),
  'edit.selectAll': draw({}), 'edit.deselectAll': draw({}),
  'layer.new': { ...draw({ name: 'Audit Layer' }), inspection: inspect, compare: context => contains(context, 'Audit Layer') },
  'layer.activate': { setup: addedLayer, params: ({ setup: layer }) => ({ id: layer.id }) },
  'layer.duplicate': { setup: addedLayer, params: ({ setup: layer }) => ({ id: layer.id }) },
  'layer.merge': on(layers, ids => ({ ids, into: ids[0] })),
  'layer.move': on(layers, ids => ({ id: ids[0], to: 0 })),
  'layer.others': on(layers, ids => ({ id: ids[0], hide: true })),
  'layer.set': on(addedLayer, ({ id }) => ({ id, name: 'Renamed Audit Layer' }), gains('document.inspect', 'Renamed Audit Layer')),
  'color.convert': draw({ color: { model: 'rgb', r: 0.2, g: 0.4, b: 0.6 }, to: 'cmyk' }),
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
    // Studio names a folder per batch which does not exist yet; the real engine has to make it. Every batch gives the same names.
    'file.exportBatch': {
      steps: [true, true, false].map(folders => ({
        command: 'file.exportBatch', params: { job: { versions: [{ name: 'Proof', format: 'pdf' }], fileName: 'batch', folders } },
      })),
      saved: ['Proof - batch.pdf', 'Proof - batch-2.pdf', 'batch.pdf'],
    },
    ...Object.fromEntries([
      'document.inspect', 'document.preferences', 'document.list', 'file.info', 'file.info.get', 'layer.new',
      'condition.new', 'swatch.addColorTheme', 'swatch.newColorGroup', 'edit.selectAll', 'font.list', 'guide.list',
      'ink.list', 'index.list', 'anchor.list', 'conveyor.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspect;
/** `document.inspect` leaves out effects, tables, styles and lists; the serialized document holds them all. */
export const snapshot = context => reading(context, 'file.serialize');

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: addedLayer };

/** What a refused generated command is given to work on. */
export const states = statesFor(book, bookSource);

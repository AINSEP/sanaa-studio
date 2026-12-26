import { readdir } from 'node:fs/promises';
import { mustCall, parse, tool } from '../attempt.mjs';
import { outsideFile, wrongType } from '../control.mjs';
import { inspectTool } from '../direct.mjs';
import { call, file, output, pdf, png } from './common.mjs';

export const media = ['page.pdf', 'pattern.png'];
const pages = [1];
const headerFooter = { header_center: 'Sample header', footer_center: 'Sample footer', pages, font: 'Helvetica', font_size: 8 };
async function open({ trace, session }) {
  const result = await trace.invoke(session, tool('doc_open', { path: session.paths.input['page.pdf'] }), 'setup');
  if (result.reason) throw new Error(result.reason);
  const doc = parse(result.text).doc;
  if (!Number.isInteger(doc) || doc < 1) throw new Error('The PDF setup did not report a document ID.');
  return doc;
}
const source = ({ session }) => session.paths.input['page.pdf'];
const doc = params => ({ setup: open, params: context => ({ doc: context.setup, ...params }) });
const docInfo = inspectTool('doc_info', context => ({ doc: context.setup }));
const pageCount = delta => ({ before, after }) => {
  const from = before?.pages?.length;
  const to = after?.pages?.length;
  return { ok: Number.isInteger(from) && to === from + delta, before: from, after: to, expectedDifference: delta };
};
const changePages = (params, delta, setup = open) => ({ ...doc(params), setup, inspection: docInfo, compare: pageCount(delta) });
const two = async context => {
  const document = await open(context);
  await call(context, 'page.insert_blank', { doc: document, at: 2, width: 96, height: 72 });
  return document;
};
const save = context => ({ doc: context.setup, path: output(context.session, 'audit.pdf'), full: true });
const text = { page: 1, text: 'Sample page', rect: [8, 8, 60, 28], font: 'Helvetica', size: 10 };
const withText = async context => {
  const document = await open(context);
  await call(context, 'edit.text', { doc: document, ...text });
  return document;
};

export function controls(path) {
  const params = context => ({ doc: context.setup, pages, degrees: 90 });
  return {
    wrongType: { ...wrongType('page.rotate', {}), setup: open,
      good: (session, context) => session.command('page.rotate', params(context)),
      bad: (session, context) => session.command('page.rotate', { ...params(context), degrees: 'sideways' }) },
    outside: outsideFile({ command: 'file.save', setup: open, args: save }, path + '.pdf'),
  };
}

export const commands = {
  'file.open': { params: context => ({ path: source(context) }) },
  'file.properties': doc({}),
  'file.word_count': { ...doc({ pages }), setup: withText },
  'file.close': doc({ discard_changes: true }),
  'file.save': { setup: open, params: save, files: file('audit.pdf', pdf) },
  'page.boxes': doc({ box: 'crop', pages, rect: [4, 4, 60, 60] }),
  'page.combine': {
    params: context => ({ paths: [source(context), source(context)], out: output(context.session, 'joined.pdf') }),
    files: file('joined.pdf', pdf),
  },
  'page.delete': changePages({ pages: [2] }, -1, two),
  'page.duplicate': changePages({ pages, at: 2 }, 1),
  'page.extract': {
    setup: two, params: context => ({ doc: context.setup, pages, out: output(context.session, 'page.pdf') }),
    files: file('page.pdf', pdf),
  },
  'page.insert': {
    ...changePages({ at: 2 }, 1), params: context => ({ doc: context.setup, path: source(context), at: 2 }),
  },
  'page.insert_blank': changePages({ at: 2, width: 96, height: 72 }, 1),
  'page.replace': { setup: two, params: context => ({ doc: context.setup, path: source(context), pages: [2], from_pages: pages }) },
  'page.reverse': { ...doc({ pages: [1, 2] }), setup: two },
  'page.rotate': doc({ pages, degrees: 90 }),
  'comment.hide_all': doc({ hidden: true }),
  'edit.attach': { setup: open, params: ({ setup, session }) => ({ doc: setup, path: session.paths.input['pattern.png'], name: 'Sample Pattern' }) },
  'edit.background': doc({ color: '#caddf0', opacity: 0.5, pages }),
  'edit.edit_text': { ...doc({ page: 1 }), setup: withText },
  'edit.find': { ...doc({ query: 'Sample', start_page: 1, limit: 10 }), setup: withText },
  'edit.column_select': { ...doc({ pages, rect: [0, 0, 64, 64], format: 'text' }), setup: withText },
  'edit.header_footer': doc(headerFooter),
  'edit.link': doc({ page: 1, to_page: 1, rect: [8, 8, 20, 20], highlight: 'outline', visible: true }),
  'edit.replace': { ...doc({ find: 'Sample', replace: 'Proof', pages, all: true }), setup: withText },
  'edit.image': { setup: open, params: ({ setup, session }) => ({ doc: setup, page: 1, path: session.paths.input['pattern.png'], rect: [12, 12, 36, 36] }) },
  // Only a page with a plain web address has something to link; the small size keeps it on one line.
  'edit.links_from_urls': { ...doc({}), setup: async context => {
    const id = await open(context);
    await call(context, 'edit.text', { doc: id, ...text, text: 'https://example.com', size: 4 });
    return id;
  } },
  'edit.redo': { ...doc({}), setup: async context => {
    const id = await withText(context);
    await call(context, 'edit.undo', { doc: id });
    return id;
  } },
  'edit.text': doc(text),
  'edit.undo': { ...doc({}), setup: withText },
  'edit.watermark': doc({ text: 'Proof', pages, color: '#224488', opacity: 0.5 }),
  'export.image': {
    setup: open, params: context => ({ doc: context.setup, folder: output(context.session, 'rendered'), pages, format: 'png', dpi: 36 }),
    async files({ session }) {
      const names = await readdir(output(session, 'rendered'));
      if (names.length !== 1 || !names[0].endsWith('.png')) throw new Error('Expected one rendered PNG page.');
      return file('rendered/' + names[0], png);
    },
  },
  'export.text': {
    setup: withText, params: context => ({ doc: context.setup, pages, path: output(context.session, 'proof.txt') }),
    files: [{ file: 'proof.txt', mime: 'text/plain', includes: 'Sample page' }],
  },
  'form.detect': doc({ pages, add: false }),
  'ocr.enhance': doc({ pages, level: 25, despeckle: true }),
};

const addBlank = { command: 'page.insert_blank', params: { at: 2, width: 96, height: 72 } };
export const studio = {
  namespace: 'pdf', source: 'page.pdf',
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.pdf',
  open: async (context, path) => {
    const { documentCommands } = await import('../../../features/pdfcraft/src/catalog.ts');
    const { doc } = await mustCall(context, 'doc_open', { path });
    return step => documentCommands.has(step.command) ? { doc, ...step.params } : step.params;
  },
  cases: {
    'export.image': { tool: 'pdf.export', input: { format: 'png', pages, dpi: 36 } },
    'edit.background': { params: { color: '#caddf0', opacity: 0.5, pages } },
    'edit.text': { params: text },
    'edit.find': { steps: [{ command: 'edit.text', params: text },
      { command: 'edit.find', params: { query: 'Sample', start_page: 1, limit: 10 } }] },
    'edit.header_footer': { params: headerFooter },
    'edit.watermark': { params: { text: 'Proof', pages, color: '#224488', opacity: 0.5 } },
    'page.boxes': { params: { box: 'crop', pages, rect: [4, 4, 60, 60] } },
    'page.duplicate': { params: { pages, at: 2 } },
    'page.insert_blank': { params: addBlank.params },
    'page.delete': { steps: [addBlank, { command: 'page.delete', params: { pages: [2] } }] },
    'page.reverse': { steps: [addBlank, { command: 'page.reverse', params: { pages: [1, 2] } }] },
    'page.rotate': { params: { pages, degrees: 90 } },
    'file.properties': {},
    'form.detect': { params: { pages, add: false } },
    'comment.hide_all': { params: { hidden: true } },
    'ocr.enhance': { params: { pages, level: 25, despeckle: true } },
  },
};

export const observe = context => docInfo(context);

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: open };

/** What a refused generated command is given to work on. */
export const states = [
  { when: /no links to remove/u, steps: async (context, id) => {
    await call(context, 'edit.text', { doc: id, ...text, text: 'https://example.com', size: 4 });
    await call(context, 'edit.links_from_urls', { doc: id });
    return id;
  } },
];

// What a refused generated DesignCraft command is given to work on. The first matching message wins.
import { call, readable } from './common.mjs';

async function box(context, content, rect = [50, 50, 250, 200]) {
  const { id } = await call(context, 'frame.create', { rect, content });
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
const shapes = async context => {
  const made = [];
  for (const rect of [[50, 50, 150, 150], [100, 100, 200, 200], [180, 60, 260, 140]]) {
    made.push((await box(context, 'graphic', rect)).id);
  }
  await call(context, 'selection.set', { ids: made });
};
const picture = async context => {
  await call(context, 'place.load', { path: context.session.paths.input['pattern.png'] });
  await call(context, 'place.drop', { x: 60, y: 60 });
};
const heading = ['style.paragraph.create', { name: 'Audit Heading' }];
const entries = [{ style: 'Audit Heading' }];
const styleKinds = ['character', 'paragraph', 'object', 'cell', 'table'];

const to = (when, ...steps) => ({ when, steps });
const after = (when, first, ...steps) => ({ when, steps: async context => {
  await first(context);
  for (const [command, params] of steps) await call(context, command, params);
} });

/** A new book holding the current document. */
export const openBook = (book, saved) => async context => {
  await call(context, 'book.new', { path: book(context) });
  // The engine adds its own extension to the name, and reads only from the job's input folder.
  const { path } = await call(context, 'file.save', { path: saved(context) });
  await call(context, 'book.add', { path: await readable(context, path) });
};

/** Every state. `book` and `saved` name the files a book and a saved document are written to. */
export function statesFor(book, saved) {
  return [
    ...textStates(),
    ...objectStates(),
    ...namedStates(),
    { when: /no book open|the book is empty/u, steps: openBook(book, saved) },
    { when: /document has never been saved/u,
      steps: async context => { await call(context, 'file.save', { path: saved(context) }); } },
  ];
}

function textStates() {
  return [
    after(/insertion point in a table|not in a table cell/u, typing, ['table.insert', { rows: 3, cols: 3 }]),
    after(/no tab stop/u, typing, ['type.tabs.add', { position: 36 }], ['type.tabs.add', { position: 72 }]),
    after(/the document has no i|no index/u, typing, ['index.addReference', { topic: 'Words' }], ['index.generate', {}]),
    after(/document has no tab|no table of contents/u, typing, heading, ['toc.generate', { entries }]),
    after(/no (?:earlier|later) note/u, typing, ['note.new', { text: 'Generated' }], ['note.new', { text: 'Second' }]),
    { when: /select text|select the text|select some text|no text insertion point|edit text or select|no such story|no story\b|no text frame|no text selected/u,
      steps: typing },
    { when: /not a text frame|select a text frame/u, steps: textFrame },
  ];
}

function objectStates() {
  return [
    after(/clipboard is empty/u, object, ['edit.copy', {}]),
    after(/no text wrap/u, object, ['object.textWrap', { mode: 'boundingBox' }]),
    after(/no library open|no item 0/u, object, ['library.new', {}], ['library.add', {}]),
    after(/conveyor is empty/u, object, ['conveyor.collect', {}]),
    after(/no state 0|not a multi-state object/u, shapes, ['states.create', {}]),
    { when: /two or more|at least three objects|no objects/u, steps: shapes },
    { when: /placed graphic|placed raster image|placed image|missing asset|missing image/u, steps: picture },
    { when: /nothing loaded in the place cursor/u, steps: async context => {
      await call(context, 'place.load', { path: context.session.paths.input['pattern.png'] });
    } },
    { when: /nothing selected|no such item|select objects|select an object|select a frame|no selection/u, steps: object },
    to(/no library open/u, ['library.new', {}]),
  ];
}

// Things a document only has once something made them, under the name a generated input asks for.
function namedStates() {
  return [
    to(/no (?:character |paragraph |object |cell |table )?style `/u,
      ...styleKinds.map(kind => ['style.' + kind + '.create', { name: 'Generated' }])),
    to(/no stroke style `/u, ['strokeStyle.new', { name: 'Generated', type: 'stripes', bands: [[0, 0.3]] }]),
    to(/no TOC style `/u, heading, ['toc.style.save', { name: 'Generated', entries }]),
    to(/no condition `/u, ['condition.new', { name: 'Generated' }]),
    to(/no variable `/u, ['variables.define', { name: 'Generated', type: 'custom', text: 'Sample' }]),
    to(/no such guide|no guide selected/u,
      ['guide.add', { orientation: 'horizontal', position: 100 }], ['guide.add', { orientation: 'vertical', position: 100 }]),
    to(/no saved preset `/u, ['file.savePreset', { name: 'Generated' }]),
    to(/no page 1\b|at least one page|keeps at least one page/u, ['layout.pages.insert', { count: 2 }]),
    to(/no parent with id|no parent /u, ['layout.parents.new', {}]),
    to(/no swatch `/u, ['swatch.create', { name: 'Generated', color: '#3159a2' }]),
    to(/no color group|can't rename/u, ['swatch.newColorGroup', { name: 'Generated' }],
      ['swatch.newColorGroup', { name: 'name' }]),
    after(/no article `/u, object, ['article.new', { name: 'Generated' }]),
    to(/no bookmark/u, ['bookmark.add', { name: 'Generated' }]),
  ];
}

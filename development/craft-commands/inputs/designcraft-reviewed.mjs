// Reviewed DesignCraft inputs for commands which need a story, note, link, layout or placeholder to work on.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { becomes, call, gains, loses, on } from './common.mjs';

async function box(context, content, rect) {
  const { id } = await call(context, 'frame.create', { rect, content });
  await call(context, 'selection.set', { ids: [id] });
  return id;
}
const words = 'Sample words to work on';
const point = [60, 60];
async function typing(context) {
  const frame = await box(context, 'text', [50, 50, 250, 200]);
  await call(context, 'text.placeCaret', { frame, point });
  await call(context, 'text.insert', { text: words });
  return { frame };
}
// Types, then returns what `command` says it made.
const typed = (command, params) => async context => {
  const { frame } = await typing(context);
  return { frame, ...await call(context, command, params) };
};
const note = typed('note.new', { text: 'Split marker' });
const endnote = typed('endnote.insert', { text: 'Audit endnote' });
const footnote = typed('footnote.insert', { text: 'Audit footnote' });
const of = extra => made => ({ story: made.story, id: made.id, ...extra });
const twoNotes = async context => {
  const { frame } = await note(context);
  await call(context, 'note.new', { text: 'Second note' });
  // Back to the start of the text, so there is a later note to go to.
  await call(context, 'text.placeCaret', { frame, point: [50.5, point[1]] });
};
const tracked = async context => {
  const { frame } = await typing(context);
  await call(context, 'changes.track', { on: true });
  await call(context, 'text.insert', { text: ' Tracked addition' });
  const [change] = await call(context, 'changes.list', {});
  return { frame, ...change };
};
const change = made => ({ story: made.story, start: made.start });

const anchoredSetup = async context => {
  const graphic = await box(context, 'graphic', [260, 50, 300, 90]);
  await typing(context);
  return { graphic };
};
const anchored = async context => {
  const { graphic } = await anchoredSetup(context);
  await call(context, 'anchored.insert', { ids: [graphic] });
  const [first] = await call(context, 'anchored.list', {});
  return first;
};
const where = extra => made => ({ story: made.story, index: made.index, ...extra });

const twoFrames = async context => ({
  first: await box(context, 'text', [20, 20, 120, 80]), second: await box(context, 'text', [20, 120, 120, 180]),
});
const threaded = async context => {
  const made = await twoFrames(context);
  await call(context, 'text.thread', { from: made.first, to: made.second });
  return made;
};

const link = async context => {
  await call(context, 'hyperlink.create', { url: 'https://example.com' });
  const [made] = await call(context, 'hyperlink.list', {});
  return made;
};
const linked = async context => { await typing(context); await box(context, 'graphic', [260, 50, 300, 90]); return link(context); };

const parent = context => call(context, 'layout.parents.new', { name: 'Audit Parent' });
const alternate = context => call(context, 'layout.createAlternate', { name: 'Audit Layout', width: 400, height: 600 });
const pages = count => becomes({ read: 'document.inspect', pick: reply => reply?.pageCount }, count);

const records = 'name,city\nAda,London\nGrace,York\n';
const source = { name: 'audit.csv', base64: Buffer.from(records).toString('base64') };
const linkedSource = async context => {
  const path = join(context.session.folders.input, source.name);
  await writeFile(path, records);
  await call(context, 'data.source.select', { path, name: source.name });
};
const sourced = async context => {
  await typing(context);
  await call(context, 'data.source.select', source);
};
const placeholder = async context => {
  await sourced(context);
  return call(context, 'data.placeholder.add', { field: 'name' });
};

const inFrame = extra => made => ({ frame: made.frame, point, ...extra });
const selecting = ['text.placeCaret', 'text.selectWord', 'text.selectSentence', 'text.selectParagraph', 'text.selectStory'];

export const reviewed = {
  ...Object.fromEntries(selecting.map(id => [id, on(typing, inFrame())])),
  'text.selectAt': on(typing, inFrame({ unit: 'word' })),
  'text.extendTo': on(typing, inFrame({ unit: 'line' })),
  'note.edit': on(note, of({ text: 'Reviewed note' }), gains('note.list', 'Reviewed note')),
  'note.delete': on(note, of(), loses('note.list', 'Split marker')),
  'note.convertToText': on(note, of(), loses('note.list', 'Split marker')),
  'note.split': on(note, of({ at: 6 }), gains('note.list', 'marker')),
  'note.next': on(twoNotes, {}),
  'endnote.edit': on(endnote, of({ text: 'Reviewed endnote' }), gains('endnote.list', 'Reviewed endnote')),
  'endnote.delete': on(endnote, of(), loses('endnote.list', 'Audit endnote')),
  'footnote.setText': on(footnote, of({ text: 'Reviewed footnote' })),
  'footnote.delete': on(footnote, of()),
  'footnote.goToReference': on(footnote, {}),
  'changes.accept': on(tracked, change, loses('changes.list', ' Tracked addition')),
  'changes.reject': on(tracked, change, loses('changes.list', ' Tracked addition')),
  'anchored.insert': on(anchoredSetup, made => ({ ids: [made.graphic] }), gains('anchored.list', 'inline')),
  'anchored.options': on(anchored, where({ position: 'aboveLine' }), gains('anchored.list', 'aboveLine')),
  'anchored.release': on(anchored, where(), loses('anchored.list', 'inline')),
  'anchored.select': on(anchored, where()),
  'text.thread': on(twoFrames, made => ({ from: made.first, to: made.second })),
  'text.unthread': on(threaded, made => ({ frame: made.first })),
  'text.removeFromThread': on(threaded, made => ({ frame: made.second })),
  'hyperlink.edit': on(linked, made => ({ id: made.id, name: 'Audit Link' }), gains('hyperlink.list', 'Audit Link')),
  'hyperlink.goToSource': on(linked, made => ({ id: made.id })),
  'layout.parents.duplicate': on(parent, made => ({ parent: made.id })),
  'layout.parents.options': on(parent, made => ({ parent: made.id, name: 'Audit Renamed' })),
  'layout.pages.applyParent': on(parent, made => ({ pages: [0], parent: made.id })),
  'layout.parentPageSize': on(parent, made => ({ parent: made.id, page: 0, width: 300, height: 400 })),
  'layout.selectParentPage': on(parent, made => ({ parent: made.id, page: 0 })),
  'layout.alternate.duplicate': on(alternate, { layout: 0, name: 'Audit Copy' }, pages(3)),
  'layout.alternate.delete': on(alternate, { layout: 'Audit Layout' }, pages(1)),
  'layout.alternate.options': on(alternate, { layout: 'Audit Layout', width: 500, height: 700 }),
  'data.preview': on(sourced, { record: 2 }),
  'data.placeholder.add': on(sourced, { field: 'name' }),
  'data.placeholder.remove': on(placeholder, made => ({ id: made.id })),
  'data.source.update': on(linkedSource, {}),
};

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Refusal, swapDocument, type DocumentPage, type EditorDocument, type EditorDocumentPort, type LiveEditorDocument, type LiveEditors,
  type ModuleServices } from '@sanaa/contracts';
import { editorSession, keptUndos } from '@sanaa/craft/editor';
import { fakePhotoEngine } from '../testing/index.js';

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array) => Buffer.from(value).toString();
const sha = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const steps = [{ command: 'image.adjustments.invert', params: {} }];
const signal = new AbortController().signal;
const refusedWith = (pattern: RegExp) => (error: unknown) => error instanceof Refusal && pattern.test(error.message);

/** An editor tab in memory. `afterSave` stands for the owner working while a call runs. */
function editorTab(start: string, afterSave: (tab: { current: EditorDocument }, saves: number) => void = () => undefined) {
  const tab: { current: EditorDocument } = { current: { name: 'Beach.psd', bytes: bytes(start) } };
  let saves = 0;
  const editor: EditorDocumentPort = {
    open: async next => { tab.current = next; },
    save: async () => { const saved = tab.current; afterSave(tab, ++saves); return saved; },
    replace: async ({ expected, next }) => {
      if (sha(tab.current.bytes) !== expected) return { replaced: false, current: tab.current };
      tab.current = next;
      return { replaced: true, saved: next };
    },
  };
  return { editor, tab };
}
/** The session tools use, over this editor tab. */
function working(editor: EditorDocumentPort) {
  const live = { ...editor, saved: async () => undefined };
  const session = editorSession({ editors: { connect: async () => live }, moduleId: 'photocraft', version: '1.0.0', signal, services: {} as ModuleServices });
  const { engine } = fakePhotoEngine();
  return {
    edit: (command = steps[0]!.command) => session.run({}, open => session.edit(open,
      current => engine.document({ bytes: current, steps: [{ command, params: {} }], signal }))),
    revert: () => session.run({}, session.revert),
    answered: () => session.run({}, session.answered),
  };
}
const edit = (editor: EditorDocumentPort) => working(editor).edit();

test('a document changed while the AI edit ran gets the edit redone on top of the owner\'s work', async () => {
  const { editor, tab } = editorTab('start', (open, saves) => {
    if (saves === 1) open.current = { ...open.current, bytes: bytes('start+hand') };
  });
  await edit(editor);
  assert.equal(text(tab.current.bytes), 'start+hand+image.adjustments.invert');
});

test('an edit is not carried to another document, and gives up while the document keeps changing', async () => {
  const switched = editorTab('start', (open, saves) => { if (saves === 1) open.current = { name: 'Other.psd', bytes: bytes('other') }; });
  await assert.rejects(edit(switched.editor), refusedWith(/different document/));
  assert.equal(text(switched.tab.current.bytes), 'other');

  let strokes = 0;
  const busy = editorTab('start');
  const replace = busy.editor.replace;
  busy.editor.replace = request => {
    busy.tab.current = { ...busy.tab.current, bytes: bytes('stroke ' + ++strokes) };
    return replace(request);
  };
  await assert.rejects(edit(busy.editor), refusedWith(/kept changing/));
  assert.equal(text(busy.tab.current.bytes), 'stroke 3');
});

test('revert puts back the document before the AI edit, unless it changed since', async () => {
  const { editor, tab } = editorTab('start');
  const work = working(editor);
  await work.edit();
  await work.revert();
  assert.equal(text(tab.current.bytes), 'start');
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));

  await work.edit();
  tab.current = { ...tab.current, bytes: bytes('hand work after the edit') };
  await assert.rejects(work.revert(), refusedWith(/changed after/));
  assert.equal(text(tab.current.bytes), 'hand work after the edit');
});

test('revert takes AI edits back newest first, one per call', async () => {
  const { editor, tab } = editorTab('start');
  const work = working(editor);
  for (const command of ['one', 'two', 'three']) await work.edit(command);
  for (const left of ['start+one+two', 'start+one', 'start']) {
    await work.revert();
    assert.equal(text(tab.current.bytes), left);
  }
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
});

test('hand work between two AI edits keeps the older one out of reach', async () => {
  const { editor, tab } = editorTab('start');
  const work = working(editor);
  await work.edit('one');
  tab.current = { ...tab.current, bytes: bytes('start+one+hand') };
  await work.edit('two');
  await work.revert();
  assert.equal(text(tab.current.bytes), 'start+one+hand');
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
  assert.equal(text(tab.current.bytes), 'start+one+hand');
});

test('hand work during an AI edit keeps the older one out of reach', async () => {
  const { editor, tab } = editorTab('start', (open, saves) => {
    if (saves === 2) open.current = { ...open.current, bytes: bytes(text(open.current.bytes) + '+hand') };
  });
  const work = working(editor);
  await work.edit('one');
  await work.edit('two');
  await work.revert();
  assert.equal(text(tab.current.bytes), 'start+one+hand');
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
});

test('a refused revert keeps every step for when the document is back as the AI left it', async () => {
  const { editor, tab } = editorTab('start');
  const work = working(editor);
  await work.edit('one');
  await work.edit('two');
  const left = tab.current;
  tab.current = { ...left, bytes: bytes('hand work') };
  await assert.rejects(work.revert(), refusedWith(/changed after/));
  tab.current = left;
  await work.revert();
  await work.revert();
  assert.equal(text(tab.current.bytes), 'start');
});

test('revert goes further back when the page saves a swapped-in document as different bytes', async () => {
  const { editor, tab } = editorTab('start');
  editor.replace = async ({ expected, next }) => {
    if (sha(tab.current.bytes) !== expected) return { replaced: false, current: tab.current };
    tab.current = { ...next, bytes: bytes(text(next.bytes) + '~') };
    return { replaced: true, saved: tab.current };
  };
  const work = working(editor);
  await work.edit('one');
  await work.edit('two');
  await work.revert();
  assert.equal(text(tab.current.bytes), 'start+one~~');
  await work.revert();
  assert.equal(text(tab.current.bytes), 'start~');
});

test('only the newest twenty edits are kept', async () => {
  const { editor, tab } = editorTab('start');
  const work = working(editor);
  for (let edits = 0; edits < 21; edits += 1) await work.edit('step');
  for (let reverts = 0; reverts < 20; reverts += 1) await work.revert();
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
  assert.equal(text(tab.current.bytes), 'start+step');
});

test('large documents keep fewer steps back, and always the newest', () => {
  const sized = (...megabytes: number[]) => megabytes.map(size => ({ before: { byteLength: size * 1024 * 1024 } }));
  assert.deepEqual(keptUndos(sized(100, 100, 100)), sized(100, 100));
  assert.deepEqual(keptUndos(sized(1, 200, 56)), sized(200, 56));
  assert.deepEqual(keptUndos(sized(1, 900)), sized(900));
});

/**
 * A session over a page whose calls fail when their signal aborts before they answer, as the live adapter's do, with a
 * caller that can leave.
 */
function leaving(editor: EditorDocumentPort, commands?: LiveEditorDocument['commands']) {
  const caller = new AbortController();
  const sources: unknown[] = [];
  const during = async <T>(stop: AbortSignal, work: () => Promise<T>) => { const result = await work(); stop.throwIfAborted(); return result; };
  const connect: LiveEditors['connect'] = async ({ signal: stop }) => ({
    open: next => during(stop, () => editor.open(next)),
    save: () => during(stop, editor.save),
    replace: swap => during(stop, () => editor.replace(swap)),
    saved: async () => undefined,
    ...commands && { commands: { ...commands, run: steps => during(stop, () => commands.run(steps)), revert: () => during(stop, commands.revert) } },
  });
  const services = {
    staging: async () => ({ directory: '/staging', dispose: async () => undefined }),
    library: { publishMany: async ({ outputs }: { outputs: { provenance: { sourceIds: string[] } }[] }) => {
      sources.push(...outputs[0]!.provenance.sourceIds);
      return {};
    } },
  } as unknown as ModuleServices;
  const session = editorSession({ editors: { connect }, moduleId: 'photocraft', version: '1.0.0', signal, services });
  const run = <T>(work: (open: LiveEditorDocument) => Promise<T>) => session.run({ signal: caller.signal }, work);
  return { caller, session, sources, run };
}
const changed = async () => ({ bytes: bytes('changed') });

test('a caller that leaves before the change was sent changes nothing', async () => {
  const { editor, tab } = editorTab('start');
  const { caller, session, run } = leaving(editor);
  await assert.rejects(run(open => session.edit(open, async () => { caller.abort(); return changed(); })), { name: 'AbortError' });
  const next = leaving(editor);
  await assert.rejects(next.run(async open => {
    next.caller.abort();
    await next.session.open(open, { assetId: 'asset', document: { name: 'New.psd', bytes: bytes('new') } });
  }), { name: 'AbortError' });
  assert.equal(text(tab.current.bytes), 'start');
});

test('an edit and a revert that were sent finish, though the caller leaves', async () => {
  const { editor, tab } = editorTab('start');
  const replace = editor.replace;
  const first = leaving(editor);
  editor.replace = swap => { first.caller.abort(); return replace(swap); };
  await first.run(open => first.session.edit(open, changed));
  assert.equal(text(tab.current.bytes), 'changed');
  editor.replace = replace;
  await first.session.run({}, first.session.revert);
  assert.equal(text(tab.current.bytes), 'start');

  const second = leaving(editor);
  await second.run(open => second.session.edit(open, changed));
  editor.replace = swap => { second.caller.abort(); return replace(swap); };
  await second.run(second.session.revert);
  assert.equal(text(tab.current.bytes), 'start');
  await assert.rejects(second.session.run({}, second.session.revert), refusedWith(/no AI edit/));
});

test('an open that was sent records its source and drops the old undo, though the caller leaves', async () => {
  const { editor, tab } = editorTab('start');
  const open = editor.open;
  const { caller, session, sources, run } = leaving(editor);
  await run(page => session.edit(page, changed));
  editor.open = next => { caller.abort(); return open(next); };
  await run(page => session.open(page, { assetId: 'asset', document: { name: 'New.psd', bytes: bytes('new') } }));
  assert.equal(text(tab.current.bytes), 'new');
  await assert.rejects(session.run({}, session.revert), refusedWith(/no AI edit/));
  await session.run({}, page => session.save(page, { id: 'save', operation: 'save', engine: 'photocraft', write: async () => undefined }));
  assert.deepEqual(sources, ['asset']);
});

test('commands run in the page follow the same rule', async () => {
  let runs = 0;
  let leave = () => undefined as void;
  const commands = { run: async () => { leave(); runs += 1; return []; }, revert: async () => { leave(); },
    look: async () => ({ text: '', picture: bytes('') }) };
  const { caller, run } = leaving(editorTab('start').editor, commands);
  leave = () => caller.abort();
  await run(async page => { await page.commands!.run(steps); });
  assert.equal(runs, 1);
  const gone = leaving(editorTab('start').editor, commands);
  await assert.rejects(gone.run(async page => { gone.caller.abort(); await page.commands!.revert(); }), { name: 'AbortError' });
});

/** A PhotoCraft page as a list of tabs; the last one is active. */
function tabbedPage(start: string, refuses?: string, unsaveable?: string) {
  const tabs: EditorDocument[] = [{ name: 'Beach.psd', bytes: bytes(start) }];
  const page: DocumentPage = {
    open: async next => {
      if (text(next.bytes) === refuses) throw new Error('PhotoCraft could not open it.');
      tabs.push(next);
    },
    save: async () => {
      if (text(tabs.at(-1)!.bytes) === unsaveable) throw new Error('PhotoCraft did not save.');
      return tabs.at(-1)!;
    },
    close: async () => { tabs.pop(); },
  };
  return { page, names: () => tabs.map(tab => text(tab.bytes)), closePrevious: async () => tabs.splice(-2, 1).length > 0 };
}
const swapTo = (page: DocumentPage, expected: string, next: string) =>
  swapDocument(page, { expected: sha(bytes(expected)), next: { name: 'Beach.psd', bytes: bytes(next) } });

test('swapping keeps one tab per round trip, leaves a newer document alone and restores it when opening fails', async () => {
  const trips = tabbedPage('one');
  assert.equal((await swapTo(trips.page, 'one', 'two')).replaced, true);
  assert.equal((await swapTo(trips.page, 'two', 'three')).replaced, true);
  assert.deepEqual(trips.names(), ['three']);

  assert.equal((await swapTo(trips.page, 'two', 'four')).replaced, false);
  assert.deepEqual(trips.names(), ['three']);

  const broken = tabbedPage('one', 'two');
  await assert.rejects(swapTo(broken.page, 'one', 'two'), /could not open/);
  assert.deepEqual(broken.names(), ['one']);
});

test('a swapped document that can no longer be handed over is taken back out', async () => {
  const late = tabbedPage('one');
  const delivered: string[] = [];
  const deliver = async (saved: EditorDocument) => {
    delivered.push(text(saved.bytes));
    throw new Error('This transfer has ended.');
  };
  const request = { expected: sha(bytes('one')), next: { name: 'Beach.psd', bytes: bytes('two') }, deliver };
  await assert.rejects(swapDocument(late.page, request), /transfer has ended/);
  assert.deepEqual([delivered, late.names()], [['two'], ['one']]);
});

test('a swap that opens the result but cannot save it leaves only the previous document open', async () => {
  const stuck = tabbedPage('one', undefined, 'two');
  await assert.rejects(swapTo(stuck.page, 'one', 'two'), /did not save/);
  assert.deepEqual(stuck.names(), ['one']);
});

test('revert leaves a differently named copy alone even when its bytes match', async () => {
  const { page } = tabbedPage('start');
  const work = working({ save: page.save, open: async next => { await page.open(next); }, replace: request => swapDocument(page, request) });
  await work.edit('one');
  const copy = { ...await page.save(), name: 'Copy.psd' };
  await page.open(copy);
  await assert.rejects(work.revert(), refusedWith(/changed after/));
  assert.deepEqual(await page.save(), copy);
  await page.close();
  await work.revert();
  assert.equal(text((await page.save()).bytes), 'start');
});

test('editing an identical copy starts a separate undo history', async () => {
  const { editor, tab } = editorTab('start');
  const work = working(editor);
  await work.edit('one');
  tab.current = { ...tab.current, name: 'Copy.psd' };
  await work.edit('two');
  await work.revert();
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
  assert.equal(tab.current.name, 'Copy.psd');
  assert.equal(text(tab.current.bytes), 'start+one');
});

const unanswering = 'PhotoCraft did not answer.';

test('a document that opens behind a box stays open, and nothing is typed into the box', async () => {
  const held = tabbedPage('one', undefined, 'two');
  held.page.boxed = () => true;
  const result = await swapTo(held.page, 'one', 'two');
  assert.deepEqual([result.replaced && result.waiting, held.names()], ['PhotoCraft did not save.', ['two']]);
});

/** An editor tab where every swapped document comes up behind a box, and nothing works until the box is answered. */
function boxedTab(start: string) {
  const held = editorTab(start);
  const { open, save, replace } = held.editor;
  const box = { up: false };
  const blocked = () => { if (box.up) throw new Error(unanswering); };
  held.editor.open = async next => { blocked(); await open(next); };
  held.editor.save = async () => { blocked(); return save(); };
  held.editor.replace = async request => {
    blocked();
    const result = await replace(request);
    if (!result.replaced) return result;
    box.up = true;
    return { ...result, waiting: unanswering };
  };
  return { ...held, box };
}

test('an edit held up by a box is made once, and is taken back in place after the box is answered', async () => {
  const { editor, tab, box } = boxedTab('start');
  const work = working(editor);
  assert.equal((await work.edit()).waiting, unanswering);
  assert.equal(text(tab.current.bytes), 'start+image.adjustments.invert');
  assert.equal(await work.answered(), false, 'The box is still up.');

  // Answering it changed what the editor holds, as converting the colours does.
  box.up = false;
  tab.current = { ...tab.current, bytes: bytes('converted') };
  assert.equal(await work.answered(), true);
  assert.deepEqual(await work.revert(), { waiting: unanswering });
  assert.equal(text(tab.current.bytes), 'start');
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
});

test('an edit whose result was never read is taken back by opening the earlier document beside it', async () => {
  const { editor, tab, box } = boxedTab('start');
  const work = working(editor);
  await work.edit();
  await assert.rejects(work.revert(), /did not answer/);
  // The owner answered the box by hand, and may have worked on the document since.
  box.up = false;
  tab.current = { ...tab.current, bytes: bytes('edited+hand') };
  assert.deepEqual(await work.revert(), { beside: true });
  assert.equal(text(tab.current.bytes), 'start');
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
});

test('a picture that brings up the box at every reopen is taken back one edit at a time', async () => {
  const { editor, tab, box } = boxedTab('start');
  const work = working(editor);
  const answer = async () => { box.up = false; assert.equal(await work.answered(), true); };
  for (const command of ['one', 'two']) {
    await work.edit(command);
    await answer();
  }
  for (const left of ['start+one', 'start']) {
    assert.deepEqual(await work.revert(), { waiting: unanswering });
    assert.equal(text(tab.current.bytes), left);
    await answer();
  }
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));
});

test('the step before one that was opened beside is still taken back in place', async () => {
  const { editor, tab, box } = boxedTab('start');
  const work = working(editor);
  await work.edit('one');
  box.up = false;
  await work.answered();
  await work.edit('two');
  box.up = false; // Answered by hand, so the second edit was never read.
  assert.deepEqual(await work.revert(), { beside: true });
  assert.equal(text(tab.current.bytes), 'start+one');
  assert.deepEqual(await work.revert(), { waiting: unanswering });
  assert.equal(text(tab.current.bytes), 'start');
});

/** Tabs where the edited document can open next to the one it replaces. `seen` is every set of tabs there was. */
function besidePage(start: string, { open = true, unsaveable }: { open?: boolean; unsaveable?: string } = {}) {
  const held = tabbedPage(start, undefined, unsaveable);
  const seen: string[][] = [];
  const note = async <T>(work: Promise<T>) => { const result = await work; seen.push(held.names()); return result; };
  const page: DocumentPage = {
    ...held.page,
    open: next => open ? note(held.page.open(next)) : Promise.reject(new Error('PhotoCraft could not open it.')),
    close: () => note(held.page.close()),
    beside: {
      only: async () => held.names().length === 1,
      closePrevious: () => note(held.closePrevious()),
    },
  };
  return { page, seen, names: held.names };
}

test('the only open document stays until the edited one is open, so the editor never stands empty', async () => {
  const tab = besidePage('one');
  assert.equal((await swapTo(tab.page, 'one', 'two')).replaced, true);
  assert.deepEqual(tab.seen, [['one', 'two'], ['two']]);
});

test('a swap that fails leaves the document it would have replaced untouched', async () => {
  const closed = besidePage('one', { open: false });
  await assert.rejects(swapTo(closed.page, 'one', 'two'), /could not open/);
  assert.deepEqual([closed.names(), closed.seen], [['one'], []]);
  const stuck = besidePage('one', { unsaveable: 'two' });
  await assert.rejects(swapTo(stuck.page, 'one', 'two'), /did not save/);
  assert.deepEqual(stuck.names(), ['one']);
});

test('the replaced document stays open behind one that a box holds up', async () => {
  const tab = besidePage('one', { unsaveable: 'two' });
  tab.page.boxed = () => true;
  const held: string[] = [];
  tab.page.beside!.closePrevious = async () => false;
  tab.page.beside!.held = previous => { held.push(text(previous.bytes)); };
  const result = await swapTo(tab.page, 'one', 'two');
  assert.equal(result.replaced && result.waiting, 'PhotoCraft did not save.');
  assert.deepEqual([tab.names(), held], [['one', 'two'], ['one']]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { documentDigest } from '@sanaa/contracts';
import { decode, encode, keyedEditor } from '@sanaa/craft/testing/keyed';
import { createEditorDocument } from '../ui/document.js';

/** TextureCraft with its one project, which it names `cube.tcraft` whatever file it came from. */
function texturecraft() {
  const project = { text: '', unsaved: false };
  const keys: string[] = [];
  const page = keyedEditor({
    pressed(combo) {
      keys.push(combo);
      // With unsaved work it asks in a dialog before showing its picker.
      if (combo === 'C+o' && !project.unsaved) page.pick();
      if (combo === 'C+s' && project.text) {
        project.unsaved = false;
        page.download('cube.tcraft', encode(project.text));
      }
    },
    opened: ({ bytes }) => { project.text = decode(bytes); },
    unsaved: () => project.unsaved,
  });
  return { page, project, keys, editor: createEditorDocument(page.frame) };
}
const file = (text: string) => ({ name: 'Crate.tcraft', bytes: encode(text) });

test('a saved project keeps the name it was opened under', async () => {
  const { editor } = texturecraft();
  await editor.open(file('one'));
  const saved = await editor.save();
  assert.equal(saved.name, 'Crate.tcraft');
  assert.equal(decode(saved.bytes), 'one');
});

test('opening over unsaved work is refused, and the work stays', async () => {
  const { project, keys, editor } = texturecraft();
  await editor.open(file('one'));
  Object.assign(project, { text: 'one, painted', unsaved: true });
  keys.length = 0;
  await assert.rejects(editor.open(file('two')), /has unsaved work/);
  assert.deepEqual([project.text, keys], ['one, painted', []]);
});

test('work that only Studio took is not replaced either, until the Library has it', async () => {
  const { project, editor } = texturecraft();
  await editor.open(file('one'));
  Object.assign(project, { text: 'one, painted', unsaved: true });
  // An AI look, or a save the Library refused.
  await editor.save();
  await assert.rejects(editor.open(file('two')), /has unsaved work/);
  assert.equal(project.text, 'one, painted');
  await editor.save();
  editor.filed!();
  await editor.open(file('two'));
  assert.equal(project.text, 'two');
});

test('a swap saves the owner\'s work first, so the edited project takes its place without a question', async () => {
  const { project, editor } = texturecraft();
  await editor.open(file('one'));
  project.unsaved = true;
  const result = await editor.replace({ expected: await documentDigest(encode('one')), next: file('two') });
  assert.equal(result.replaced, true);
  assert.equal(project.text, 'two');
});

/** The owner saves to the Library: Studio takes the save, then says it was filed. */
async function filed(editor: ReturnType<typeof texturecraft>['editor']) {
  await editor.save();
  editor.filed!();
}

test('a filed project lets the page go, and then nothing more is done to it', async () => {
  const { editor } = texturecraft();
  await editor.open(file('one'));
  await filed(editor);
  await editor.release!();
  await assert.rejects(editor.save(), /reloading/);
});

test('the page stays without a filed save, or with work newer than it', async () => {
  const unfiled = texturecraft();
  await unfiled.editor.open(file('one'));
  await assert.rejects(unfiled.editor.release!(), { block: 'unconfirmed' });
  const painted = texturecraft();
  await painted.editor.open(file('one'));
  await filed(painted.editor);
  Object.assign(painted.project, { text: 'one, painted', unsaved: true });
  await assert.rejects(painted.editor.release!(), { block: 'unsaved' });
  assert.equal(painted.project.unsaved, true, 'The check does not save over what it found.');
  assert.equal(decode((await painted.editor.save()).bytes), 'one, painted', 'The editor still takes calls.');
});

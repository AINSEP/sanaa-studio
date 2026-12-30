import assert from 'node:assert/strict';
import test from 'node:test';
import { framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document/index.js';

type Key = { type: string; key: string; ctrlKey: boolean; metaKey: boolean; shiftKey?: boolean };

test('PhotoCraft turns light or dark by its brightness shortcuts, and is left alone while it already matches', async () => {
  const pressed: Key[] = [];
  const page = framedEditor({ elements: { photocraft_loading: false as unknown as object }, pressed: key => pressed.push(key) });
  const editor = createEditorDocument(page.frame);
  // It starts in its dark theme.
  await editor.theme!('dark');
  assert.equal(pressed.length, 0);
  await editor.theme!('light');
  const downs = () => pressed.splice(0).filter(key => key.type === 'keydown')
    .map(key => [key.key, key.shiftKey, key.ctrlKey || key.metaKey]);
  // To the lightest, then one step back to the grey.
  assert.deepEqual(downs(), ['F2', 'F2', 'F2', 'F1'].map(key => [key, true, true]));
  await editor.theme!('dark');
  assert.deepEqual(downs(), Array.from({ length: 3 }, () => ['F1', true, true]));
});

test('PhotoCraft ends dark when Studio turns back while it is still turning light', async () => {
  const pressed: Key[] = [];
  const page = framedEditor({ elements: { photocraft_loading: false as unknown as object }, pressed: key => pressed.push(key) });
  const editor = createEditorDocument(page.frame);
  await Promise.all([editor.theme!('light'), editor.theme!('dark')]);
  const downs = pressed.filter(key => key.type === 'keydown').map(key => key.key);
  assert.deepEqual(downs, ['F2', 'F2', 'F2', 'F1', 'F1', 'F1', 'F1']);
});

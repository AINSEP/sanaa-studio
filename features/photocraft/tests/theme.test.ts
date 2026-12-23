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
  assert.deepEqual(downs(), Array.from({ length: 3 }, () => ['F2', true, true]));
  await editor.theme!('dark');
  assert.deepEqual(downs(), Array.from({ length: 3 }, () => ['F1', true, true]));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { NewCanvas } from '../src/pages/CanvasPage.js';

const newCanvasForm = (id?: string) => NewCanvas({ model: {
  t: (key: string) => key, doc: id ? { id } : undefined,
} as unknown as Parameters<typeof NewCanvas>[0]['model'] });

test('the New canvas form is replaced, and so closed, when another canvas opens', () => {
  assert.notEqual(newCanvasForm('first').key, newCanvasForm().key);
  assert.notEqual(newCanvasForm('first').key, newCanvasForm('second').key);
  assert.equal(newCanvasForm('first').key, newCanvasForm('first').key);
});

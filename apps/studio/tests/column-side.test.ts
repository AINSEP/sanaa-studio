import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement, type ReactNode } from 'react';
import { initialColumn } from '../src/shell/column-state.js';
import { createSlotStore, PageSlotsProvider, useControlsPresence, useRightColumn } from '../src/shell/page-slots.js';
import { runHook } from './run-hook.js';

/** The tab's saved preferences, as the browser would keep them. */
function preferences(context: TestContext, initial: Record<string, string>) {
  const saved = new Map(Object.entries(initial));
  const before = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => { saved.set(key, value); } },
  });
  context.after(() => {
    if (before) Object.defineProperty(globalThis, 'sessionStorage', before);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  });
  return saved;
}

test('an editor opens on the chat whatever an ordinary page last showed, and each kind remembers its own side', async context => {
  const saved = preferences(context, { 'sanaa.column.side': 'controls' });
  const store = createSlotStore();
  let editor = false;
  const column = runHook(() => { useControlsPresence(true, editor); return useRightColumn(); },
    probe => createElement(PageSlotsProvider, { store, children: probe as ReactNode }));
  context.after(() => column.unmount());
  const open = async (kind: 'editor' | 'page') => { editor = kind === 'editor'; column.rerender(); await column.settle(); return column.current.side; };

  assert.equal(await open('page'), 'controls', 'the choice already saved for ordinary pages is kept');
  assert.equal(await open('editor'), 'ai');
  column.current.show('controls');
  await column.settle();
  assert.equal(column.current.side, 'controls');
  assert.equal(await open('page'), 'controls');
  column.current.show('ai');
  await column.settle();
  assert.equal(column.current.side, 'ai');
  assert.equal(await open('editor'), 'controls', 'Controls on an editor is remembered for editors');
  column.current.show('ai');
  await column.settle();
  assert.equal(column.current.side, 'ai', 'asking for the chat works on an editor');
  assert.equal(saved.get('sanaa.column.side'), 'ai');
  column.current.show('controls');
  assert.deepEqual(initialColumn(), { side: 'ai', editorSide: 'controls', open: false });
});

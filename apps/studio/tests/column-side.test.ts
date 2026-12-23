import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement, type ReactNode } from 'react';
import { WorkspaceBoundary } from '../src/shell/workspace-boundary.js';
import { initialColumn, useAssistantReveal } from '../src/shell/column-state.js';
import { createSlotStore, PageSlotsProvider, useControlsPresence, useNoControls, useRightColumn } from '../src/shell/page-slots.js';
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

test('a saved Controls side waits for the page to report whether it has controls', async context => {
  preferences(context, { 'sanaa.column.side': 'controls' });
  const store = createSlotStore();
  let controls: boolean | undefined;
  const reveals: boolean[] = [];
  const column = runHook(() => {
    useControlsPresence(controls === true);
    useNoControls(controls === false);
    const column = useRightColumn();
    const chat = useAssistantReveal(column, { narrow: false, page: '/canvas', editor: false });
    reveals.push(chat.opened);
    return column;
  }, probe => createElement(PageSlotsProvider, { store, children: probe }));
  context.after(() => column.unmount());
  assert.deepEqual(reveals, [false]);
  controls = true;
  column.rerender();
  await column.settle();
  assert.ok(reveals.every(opened => !opened));
  controls = undefined;
  column.rerender();
  await column.settle();
  assert.ok(reveals.every(opened => !opened));
  controls = false;
  column.rerender();
  await column.settle();
  assert.equal(reveals.at(-1), true);
});

test('the AI button can reveal the assistant before controls are known', async context => {
  preferences(context, { 'sanaa.column.side': 'controls' });
  const column = runHook(() => {
    const column = useRightColumn();
    const chat = useAssistantReveal(column, { narrow: true, page: '/canvas', editor: false });
    return { ...column, chat };
  }, probe => createElement(PageSlotsProvider, { children: probe }));
  context.after(() => column.unmount());
  assert.equal(column.current.chat.opened, false);
  column.current.show('ai');
  await column.settle();
  assert.equal(column.current.chat.shown, true);
  assert.equal(column.current.chat.opened, true);
});

test('a page without controls reveals the assistant with Controls saved', context => {
  preferences(context, { 'sanaa.column.side': 'controls' });
  const chat = runHook(() => useAssistantReveal(useRightColumn(), { narrow: false, page: '/settings', editor: false }),
    probe => createElement(PageSlotsProvider, { children: probe }));
  context.after(() => chat.unmount());
  assert.deepEqual(chat.current, { shown: true, opened: true });
});

test('putting the open chat away counts as an exit, while folding, Controls and an already closed column do not', async context => {
  preferences(context, {});
  let controls = true;
  const column = runHook(() => {
    useControlsPresence(controls);
    const column = useRightColumn();
    const chat = useAssistantReveal(column, { narrow: true, page: '/canvas', editor: false });
    return { ...column, close: () => column.close(chat.shown) };
  },
    probe => createElement(PageSlotsProvider, { children: probe as ReactNode }));
  context.after(() => column.unmount());
  const exits = async (side: 'ai' | 'controls', leave: 'close' | 'fold') => {
    column.current.show(side);
    await column.settle();
    column.current[leave]();
    await column.settle();
    assert.equal(column.current.open, false);
    return column.current.chatExits;
  };
  assert.equal(await exits('ai', 'fold'), 0);
  assert.equal(await exits('controls', 'close'), 0);
  assert.equal(await exits('ai', 'close'), 1);
  controls = false;
  column.rerender();
  await column.settle();
  assert.equal(await exits('controls', 'close'), 1, 'The assistant was never shown while waiting for controls.');
  column.current.close();
  await column.settle();
  assert.equal(column.current.chatExits, 1);
});

for (const page of ['/canvas', '/library', '/video']) {
  test(`a failed ${page} page leaves room for the assistant with Controls saved`, async context => {
    preferences(context, { 'sanaa.column.side': 'controls' });
    const column = runHook(() => {
      const boundary = WorkspaceBoundary({ children: null });
      const chat = useAssistantReveal(useRightColumn(), { narrow: false, page, editor: false });
      return { chat, fail: boundary.props.onError, retry: boundary.props.onRetry };
    }, probe => createElement(PageSlotsProvider, { children: probe }));
    context.after(() => column.unmount());
    assert.equal(column.current.chat.shown, page === '/video');
    column.current.fail(new Error('Page failed'));
    await column.settle();
    assert.equal(column.current.chat.shown, true);
    column.current.retry();
    await column.settle();
    assert.equal(column.current.chat.shown, page === '/video');
  });
}

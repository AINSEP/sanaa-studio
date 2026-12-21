import assert from 'node:assert/strict';
import test from 'node:test';
import { handleCanvasShortcut } from '../src/pages/canvas-shortcuts.js';

type Event = Parameters<typeof handleCanvasShortcut>[1];
type Model = Parameters<typeof handleCanvasShortcut>[0];

function input(key: string, props: Partial<Event> = {}) {
  const handled: string[] = [];
  const event = {
    key, target: {}, nativeEvent: { isComposing: false }, defaultPrevented: false,
    altKey: false, metaKey: false, ctrlKey: false, shiftKey: false, repeat: false,
    preventDefault: () => handled.push('prevented'), stopPropagation: () => handled.push('stopped'), ...props,
  };
  return { event: event as unknown as Event, handled };
}

function canvas() {
  const actions: unknown[] = [];
  const model = {
    board: {}, interaction: { selection: ['layer'] },
    async nudge(dx: number, dy: number) { actions.push({ dx, dy }); },
    async remove() { actions.push('delete'); },
    async clearSelection() { actions.push('clear'); },
  };
  return { model: model as unknown as Model, actions };
}

class Target extends EventTarget {
  constructor(private readonly selector?: string) { super(); }
  closest(selector: string) { return selector === this.selector ? this : null; }
}

test.before(() => {
  for (const key of ['Element', 'HTMLElement']) Object.defineProperty(globalThis, key, { configurable: true, value: Target });
});
test.after(() => {
  for (const key of ['Element', 'HTMLElement']) Reflect.deleteProperty(globalThis, key);
});

test('holding an arrow continues nudging but holding Delete calls remove only once', () => {
  const { model, actions } = canvas();
  for (const event of [input('ArrowRight').event, input('ArrowUp', { shiftKey: true, repeat: true }).event,
    input('Delete').event, input('Delete', { repeat: true }).event]) handleCanvasShortcut(model, event);
  assert.deepEqual(actions, [{ dx: 1, dy: 0 }, { dx: 0, dy: -10 }, 'delete']);
});

test('the canvas leaves typing, inspector commands, and pen Escape to their owning controls', () => {
  const { model, actions } = canvas();
  const inputs = [
    input('Delete', { target: new Target('input, textarea, select, [role="textbox"]') }),
    input('Delete', { target: new Target('[data-slot-panel]') }),
    input('Escape', { target: new Target('[data-canvas-pen]') }),
  ];
  for (const { event, handled } of inputs) {
    handleCanvasShortcut(model, event);
    assert.deepEqual(handled, []);
  }
  const escape = input('Escape');
  handleCanvasShortcut(model, escape.event);
  assert.deepEqual(escape.handled, ['prevented', 'stopped']);
  assert.deepEqual(actions, ['clear']);
});

test('unavailable undo and paste leave the browser shortcut untouched', () => {
  const { model, actions } = canvas();
  for (const key of ['z', 'v']) {
    const { event, handled } = input(key, { ctrlKey: true });
    handleCanvasShortcut(model, event);
    assert.deepEqual(handled, []);
  }
  assert.deepEqual(actions, []);
});

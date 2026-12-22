import assert from 'node:assert/strict';
import test from 'node:test';
import { closeDisclosure } from '../src/shell/disclosure-escape.js';
import { dockWantsEscape } from '../src/shell/dock-state.js';

function popover(shown = true) {
  const state = { focused: false };
  const element = { open: true, getClientRects: () => (shown ? [{}] : []), contains: () => false,
    querySelector: () => ({ focus: () => { state.focused = true; } }) };
  return { element, state };
}

function press(...popovers: ReturnType<typeof popover>[]) {
  const event = { key: 'Escape', defaultPrevented: false, target: null, preventDefault() { event.defaultPrevented = true; } };
  closeDisclosure(event, { querySelectorAll: () => popovers.map(item => item.element) as never });
  return event;
}

test('Escape closes the popover on screen, returns focus, and leaves the chat alone', () => {
  const visible = popover();
  const hidden = popover(false);
  const event = press(visible, hidden);
  assert.equal(visible.element.open, false);
  assert.equal(visible.state.focused, true);
  assert.equal(hidden.element.open, true);
  assert.equal(dockWantsEscape({ key: event.key, defaultPrevented: event.defaultPrevented, claimed: false }), false);
  assert.equal(press().defaultPrevented, false);
});

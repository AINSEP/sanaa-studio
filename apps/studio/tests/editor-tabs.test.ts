import assert from 'node:assert/strict';
import test from 'node:test';
import { besideInTabs, closeHeld, onlyTab } from '@sanaa/contracts/browser';

/** An editor with tabs. `deaf`: its tab shortcuts do nothing, as when the owner changed them. */
function tabbedEditor(open: string[], { deaf = false } = {}) {
  const tabs = [...open];
  let front = tabs.length - 1;
  const strip = {
    look: async () => JSON.stringify([tabs, front]),
    press: async (way: 'next' | 'previous') => { if (!deaf) front = (front + (way === 'next' ? 1 : tabs.length - 1)) % tabs.length; },
  };
  const page = {
    save: async () => ({ name: 'Beach.psd', bytes: new TextEncoder().encode(tabs[front]) }),
    close: async () => { tabs.splice(front, 1); front = Math.min(front, tabs.length - 1); },
  };
  return {
    strip, state: () => [tabs, tabs[front]],
    closePrevious: () => besideInTabs(strip, page).closePrevious(),
    closeHeld: () => closeHeld(strip, page, { name: 'Beach.psd', bytes: new TextEncoder().encode('before') }),
  };
}

test('looking for another tab ends on the tab it began on', async () => {
  for (const [open, only] of [[['a'], true], [['a', 'b'], false], [['a', 'b', 'c'], false]] as const) {
    const editor = tabbedEditor([...open]);
    assert.equal(await onlyTab(editor.strip), only);
    assert.equal(editor.state()[1], open.at(-1));
  }
});

test('the replaced document is closed behind the edited one', async () => {
  const editor = tabbedEditor(['before', 'after']);
  assert.equal(await editor.closePrevious(), true);
  assert.deepEqual(editor.state(), [['after'], 'after']);
  const deaf = tabbedEditor(['before', 'after'], { deaf: true });
  assert.equal(await deaf.closePrevious(), false);
  assert.deepEqual(deaf.state(), [['before', 'after'], 'after']);
});

test('a document that a box kept open is closed later, and no other one ever is', async () => {
  const held = tabbedEditor(['before', 'after']);
  await held.closeHeld();
  assert.deepEqual(held.state(), [['after'], 'after']);
  const other = tabbedEditor(['before', 'owner opened this meanwhile', 'after']);
  await other.closeHeld();
  assert.deepEqual(other.state(), [['before', 'owner opened this meanwhile', 'after'], 'after']);
});

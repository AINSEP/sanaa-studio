import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { readDockPreference, saveDockPreference } from '../src/shared/preferences.js';

function storage(values = new Map<string, string>()) {
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
}

function browserStorage(context: TestContext, name: string, get: () => unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, get });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('dock restores a legacy session value and persists updates across sessions', context => {
  const session = storage(new Map([['sanaa.dock.display', '320']]));
  const local = storage();
  browserStorage(context, 'sessionStorage', () => session);
  browserStorage(context, 'localStorage', () => local);
  assert.equal(readDockPreference('display', '280'), '320');
  saveDockPreference('display', '420');
  assert.equal(session.getItem('sanaa.dock.display'), '420');
  assert.equal(local.getItem('sanaa.dock.display'), '420');
  session.setItem('sanaa.dock.display', '300');
  assert.equal(readDockPreference('display', '280'), '420');
});

test('dock keeps session preferences when persistent browser storage is disabled', context => {
  const session = storage();
  browserStorage(context, 'sessionStorage', () => session);
  browserStorage(context, 'localStorage', () => { throw new Error('Storage disabled'); });
  assert.equal(readDockPreference('seen', 'false'), 'false');
  saveDockPreference('seen', 'true');
  assert.equal(readDockPreference('seen', 'false'), 'true');
});

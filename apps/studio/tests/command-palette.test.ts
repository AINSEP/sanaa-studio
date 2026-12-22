import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { builtinRoutes, canvasShortcuts, createRouteTable } from '@sanaa/contracts';
import { paletteEntries } from '../src/command-palette/entries.js';
import { scoreCommand, searchCommands } from '../src/command-palette/search.js';
import { canvasToolShortcuts, globalShortcuts, matchGlobalShortcut, shortcutHints, swallowed } from '../src/command-palette/shortcuts.js';

const library = { title: 'Library', keywords: ['assets', 'folders'] };
const fonts = { title: 'Fonts', keywords: ['typeface', 'Café'] };

test('palette search ranks exact and prefix titles ahead of fuzzy titles and keyword-only matches', () => {
  const assetLibrary = { title: 'Asset library', keywords: [] };
  const elsewhere = { title: 'Canvas', keywords: ['library'] };
  const entries = [elsewhere, assetLibrary, library];
  assert.deepEqual(searchCommands(entries, 'library'), [library, assetLibrary, elsewhere]);
  assert.ok(scoreCommand('lib', library) > scoreCommand('lbr', library));
  assert.deepEqual(searchCommands(entries, ''), entries);
});

test('palette search matches across title and keyword fields and requires every term', () => {
  assert.deepEqual(searchCommands([library, fonts], ' LiBr  ass '), [library]);
  assert.deepEqual(searchCommands([library, fonts], 'cafe type'), [fonts]);
  assert.deepEqual(searchCommands([library, fonts], 'cafe assets'), []);
  assert.deepEqual(searchCommands([library, fonts], 'yrarbil'), []);
});

const key = { key: 'k', code: 'KeyK', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, isComposing: false };

test('global shortcut matching accepts Command or Control and leaves claimed and composing events alone', () => {
  assert.equal(matchGlobalShortcut(key)?.toolId, 'studio.command_palette.open');
  assert.equal(matchGlobalShortcut({ ...key, key: 'K', ctrlKey: false, metaKey: true })?.toolId, 'studio.command_palette.open');
  for (const modifier of [{ ctrlKey: false }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }, { isComposing: true }]) {
    assert.equal(matchGlobalShortcut({ ...key, ...modifier }), undefined);
  }
});

test('navigation bindings map to Studio tools and handle Option-generated characters', () => {
  assert.deepEqual(matchGlobalShortcut({ ...key, key: '¬', code: 'KeyL', metaKey: true, ctrlKey: false, altKey: true }), globalShortcuts[1]);
  for (const binding of globalShortcuts) {
    if ('route' in binding) {
      assert.equal(binding.toolId, 'studio.navigate');
      assert.deepEqual(shortcutHints({ toolId: binding.toolId, route: binding.route }), [binding]);
    }
  }
});

test('Canvas tool hints reuse every editor chord and Ctrl+Z remains a Canvas shortcut', () => {
  assert.equal(canvasToolShortcuts.length, canvasShortcuts.length);
  assert.deepEqual(shortcutHints({ toolId: 'canvas.history.redo' }).map(binding => binding.key), ['z', 'y']);
  assert.equal(shortcutHints({ toolId: 'canvas.layers.nudge' }).length, 4);
  assert.equal(matchGlobalShortcut({ ...key, key: 'z', code: 'KeyZ' }), undefined);
});

test('palette routes argument-taking tools to their owners and runs available FFmpeg setup directly', () => {
  const table = createRouteTable(builtinRoutes);
  const descriptor = { description: '', risk: 'write', inputSchema: {}, keywords: [] };
  const tools = [{ ...descriptor, id: 'canvas.history.undo' }, { ...descriptor, id: 'media.ffmpeg.install' }];
  const entries = paletteEntries({ tools, table, t: key => key, canInstall: true });
  assert.deepEqual(entries.find(entry => entry.id === 'canvas.history.undo')?.command, { toolId: 'studio.navigate', route: '/canvas' });
  assert.deepEqual(entries.find(entry => entry.id === '/settings')?.command, { toolId: 'studio.shell.navigate', route: '/settings' });
  assert.deepEqual(entries.find(entry => entry.id === 'media.ffmpeg.install')?.command, { toolId: 'media.ffmpeg.install' });
  const unavailable = paletteEntries({ tools, table, t: key => key, canInstall: false });
  assert.deepEqual(unavailable.find(entry => entry.id === 'media.ffmpeg.install')?.command, { toolId: 'studio.navigate', route: '/video' });
});

test('a surface that swallows keys is found, so Studio shortcuts are read before it', async () => {
  const inside = { closest: (selector: string) => selector === '[data-swallows-keys]' ? {} : null } as unknown as EventTarget;
  assert.equal(swallowed(inside), true);
  assert.equal(swallowed({ closest: () => null } as unknown as EventTarget), false);
  assert.equal(swallowed(null), false);
  const sketch = await readFile(new URL('../../../packages/canvas-sketch/src/view.tsx', import.meta.url), 'utf8');
  assert.match(sketch, /data-swallows-keys/, 'The sketch board stops key events and says so.');
});

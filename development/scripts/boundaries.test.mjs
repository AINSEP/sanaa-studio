import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { forbidden, pinIssues } from './boundaries.mjs';

const migration = 'features/chat/migrations/history/0001-chat.ts';
const sql = 'features/chat/src/adapters/sql/history.ts';

test('feature migrations can import database modules and their own feature', () => {
  for (const spec of ['kysely', 'node:sqlite', 'better-sqlite3', '@jini-ai/db/kernel/sqlite', '@jini-ai/chat/store/sqlite']) {
    assert.equal(forbidden({ path: migration, spec }), undefined, spec);
  }
  assert.equal(forbidden({ path: migration, spec: '@sanaa/chat', target: 'features/chat/index.ts' }), undefined);
  assert.equal(forbidden({ path: migration, spec: '@sanaa/chat/sql', target: sql }), undefined);
  assert.equal(forbidden({ path: migration, spec: '@sanaa/contracts', target: 'packages/contracts/src/index.ts' }), undefined);
});

test('feature migrations reject host and UI modules', () => {
  for (const spec of ['fs', 'node:path', 'electron', 'react', 'react-dom/client', '@jini-ai/ui', '@jini-ai/platform/process']) {
    assert.equal(forbidden({ path: migration, spec }), 'host or UI access in feature migration', spec);
  }
  assert.equal(forbidden({ path: migration, spec: '../../ui/panel.js', target: 'features/chat/ui/panel.tsx' }), 'host or UI access in feature migration');
  assert.equal(forbidden({ path: migration, spec: '@sanaa/chat-agent', target: 'packages/chat-agent/src/index.ts' }), 'host or UI access in feature migration');
  assert.equal(forbidden({ path: migration, spec: '@sanaa/video', target: 'features/video/index.ts' }), 'feature imported outside apps/server');
});

test('feature root TypeScript files follow feature core rules', () => {
  const path = 'features/chat/index.ts';
  assert.equal(forbidden({ path, spec: 'node:fs' }), 'host access in feature core');
  assert.equal(forbidden({ path, spec: './src/adapters/sql/history.js', target: sql }), 'host access in feature core');
  assert.equal(forbidden({ path, spec: './src/service.js', target: 'features/chat/src/service.ts' }), undefined);
});

test('store imports require SQL or a feature migration', () => {
  const spec = '@jini-ai/chat/store/sqlite';
  assert.equal(forbidden({ path: sql, spec }), undefined);
  assert.equal(forbidden({ path: 'apps/server/src/composition/slices/chat.ts', spec }), 'database dependency outside SQL');
});

test('feature imports are allowed throughout apps/server', () => {
  const spec = '@sanaa/chat';
  const target = 'features/chat/index.ts';
  assert.equal(forbidden({ path: 'apps/server/src/http/chat.ts', spec, target }), undefined);
  assert.equal(forbidden({ path: 'apps/studio/src/chat.ts', spec, target }), 'feature imported outside apps/server');
});

test('app and package manifests must use the pinned Jini version', () => {
  const versions = new Map([['@jini-ai/core', '1.2.3']]);
  for (const directory of ['apps/server', 'packages/chat-agent']) {
    for (const field of ['dependencies', 'devDependencies']) {
      const issues = pinIssues({ manifest: { [field]: { '@jini-ai/core': '1.2.2', zod: '4.0.0' } }, directory, versions });
      assert.deepEqual(issues, [directory + ' has a non-pinned Jini dependency: @jini-ai/core.']);
    }
  }
  assert.deepEqual(pinIssues({ manifest: { dependencies: { '@jini-ai/core': '1.2.3' } }, directory: 'apps/server', versions }), []);
});

test('pure contracts and feature cores reject every entry of a host module', () => {
  for (const spec of ['electron', 'electron/main', 'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client']) {
    assert.equal(forbidden({ path: 'packages/contracts/src/index.ts', spec }), 'host access in pure contracts', spec);
    assert.equal(forbidden({ path: 'features/chat/index.ts', spec }), 'host access in feature core', spec);
  }
});

test('the type check covers the desktop preload script', () => {
  const { include } = JSON.parse(readFileSync('tsconfig.json', 'utf8'));
  assert.ok(include.includes('apps/**/*.cts'));
});

// Node code is checked without browser types. tsconfig.json keeps every file, with them: editors and tsx read it, and tsx
// only applies its JSX setting to the files it includes.
test('server code is type-checked without browser types, and browser code is checked with them', () => {
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const [all, node, dom] = ['tsconfig.json', 'tsconfig.node.json', 'tsconfig.dom.json'].map(read);
  assert.deepEqual(read('tsconfig.base.json').compilerOptions.lib, ['ES2023']);
  assert.equal(node.extends, './tsconfig.base.json');
  assert.deepEqual(node.include, all.include);
  // Every path the Node check leaves out is in the browser check.
  assert.deepEqual(node.exclude, ['**/node_modules', '**/dist', ...dom.include]);
});

test('browser and desktop code cannot hold SQL in a folder named sql', () => {
  for (const path of ['apps/studio/src/sql/query.ts', 'apps/desktop/src/sql/query.ts']) {
    assert.equal(forbidden({ path, spec: 'kysely' }), 'database dependency outside SQL', path);
  }
});

test('feature tests cannot import adapter packages or apps', () => {
  const path = 'features/canvas/tests/engines.test.ts';
  for (const [spec, target] of [['@sanaa/canvas-konva', 'packages/canvas-konva/src/index.ts'],
    ['../../../packages/font-engines/src/http.js', 'packages/font-engines/src/http.ts'],
    ['../../../apps/server/src/adapters/sql/database.js', 'apps/server/src/adapters/sql/database.ts']]) {
    assert.equal(forbidden({ path, spec, target }), 'feature test imports an adapter or app', spec);
  }
  assert.equal(forbidden({ path: 'features/project/tests/otio.test.ts', spec: '@sanaa/project-formats',
    target: 'packages/project-formats/src/otio.ts' }), undefined);
  assert.equal(forbidden({ path: 'packages/canvas-konva/tests/engine.test.ts', spec: '../src/index.js',
    target: 'packages/canvas-konva/src/index.ts' }), undefined);
});

test('pure code cannot import adapter packages, apart from command history', () => {
  const target = 'packages/trace-sqlite/src/index.ts';
  for (const path of ['features/chat/index.ts', 'features/chat/src/service.ts', 'packages/contracts/src/index.ts']) {
    assert.equal(forbidden({ path, spec: '@sanaa/trace-sqlite', target }), 'adapter package in pure code', path);
  }
  assert.equal(forbidden({ path: 'features/canvas/src/history.ts', spec: '@sanaa/command-history',
    target: 'packages/command-history/src/index.ts' }), undefined);
  assert.equal(forbidden({ path: 'packages/chat-agent/src/index.ts', spec: '@sanaa/trace-sqlite', target }), undefined);
});

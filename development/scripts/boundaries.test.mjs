import assert from 'node:assert/strict';
import test from 'node:test';
import { forbidden } from './boundaries.mjs';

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

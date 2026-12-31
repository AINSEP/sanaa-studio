import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId as id } from '@sanaa/contracts';
import { useProjectVersions } from '../src/pages/project-versions/index.js';
import { createApi } from '../src/shared/api.js';
import { useTools } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

const versionId = '00000000-0000-4000-8000-000000000002';
const point = { id, versionId, revision: 2, name: 'Teaser', tracks: 0, bytes: 124, createdAt: 1234 };
const document = { name: 'Cut', metadata: {}, stack: { name: '', markers: [], metadata: {} }, tracks: [], globalStart: null };
const restored = { project: { id, document, revision: 4 }, backup: { ...point, versionId: crypto.randomUUID(), revision: 3 } };

test('version state scopes reads, refreshes after saving and writes against the open revision', async t => {
  let active: { id: string; revision: number } | undefined;
  let saved = false;
  const writes: unknown[] = [];
  const api = createApi(async (_, request) => {
    const call = JSON.parse(String(request?.body));
    const ok = (value: unknown) => Response.json({ ok: true, value });
    if (call.id === 'project.version.list') return ok(saved && call.input.id === id ? [point] : []);
    if (call.id === 'project.version.get') return ok({ ...point, document });
    writes.push(call);
    if (call.id === 'project.version.save') { saved = true; return ok(point); }
    if (call.id === 'project.version.restore') return ok(restored);
    return Response.json({ ok: false, code: 'approval_required', message: 'Review this action.' });
  });
  const hook = runHook(() => useProjectVersions(useTools(api), active));
  t.after(hook.unmount);
  assert.equal(await hook.current.save('Teaser'), undefined);
  active = { id, revision: 2 };
  hook.rerender();
  await hook.settle();
  assert.deepEqual(hook.current.list.value, []);
  assert.deepEqual(await hook.current.save('Teaser'), point);
  await hook.settle();
  assert.deepEqual(hook.current.list.value, [point]);
  hook.current.inspect(versionId);
  await hook.settle();
  assert.deepEqual(hook.current.detail.value, { ...point, document });
  active = { id, revision: 3 };
  hook.rerender();
  assert.deepEqual(await hook.current.restore(versionId), restored);
  assert.equal(await hook.current.remove(versionId), undefined);
  assert.deepEqual(writes, [
    { id: 'project.version.save', input: { id, revision: 2, name: 'Teaser' } },
    { id: 'project.version.restore', input: { id, revision: 3, versionId } },
    { id: 'project.version.delete', input: { id, versionId } },
  ]);
  active = { id: crypto.randomUUID(), revision: 0 };
  hook.rerender();
  await hook.settle();
  assert.deepEqual(hook.current.list.value, []);
  assert.equal(hook.current.detail.value, undefined);
});

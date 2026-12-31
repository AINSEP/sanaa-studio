import assert from 'node:assert/strict';
import test from 'node:test';
import { projectGone, useProjects } from '../src/pages/project-model.js';
import { createApi } from '../src/shared/api.js';
import { ReadFailure, useTools } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

const failed = { error: new ReadFailure('Project not found.', 'not_found') };

test('an open project leaves the page when unlisted and confirmed missing', () => {
  assert.equal(projectGone('a', { value: [{ id: 'b' }] }, failed), true);
  assert.equal(projectGone('a', { value: [] }, failed), true);
});

test('a project stays open while either read still has it, or the list could not be read', () => {
  assert.equal(projectGone('a', { value: [{ id: 'a' }] }, failed), false);
  assert.equal(projectGone('a', { value: [{ id: 'b' }] }, {}), false);
  assert.equal(projectGone('a', { value: [{ id: 'b' }], error: new Error('offline') }, failed), false);
  assert.equal(projectGone('a', {}, failed), false);
  assert.equal(projectGone(undefined, { value: [] }, failed), false);
});

test('a project beyond the first fifty can be opened and cleared after deletion', async () => {
  const projects = Array.from({ length: 51 }, (_, index) => ({
    id: '10000000-0000-4000-8000-' + String(index).padStart(12, '0'), revision: 0, name: 'Project ' + index,
  }));
  const cursors: (string | undefined)[] = [];
  let laterProjects = projects.slice(50);
  const notices: string[] = [];
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    let value: unknown = [];
    if (id === 'project.list') {
      cursors.push(input.after);
      value = input.after ? laterProjects : projects.slice(0, 50);
    }
    if (id === 'project.get') {
      if (!laterProjects.length && input.id === projects[50]!.id) {
        return Response.json({ ok: false, code: 'not_found', message: 'Project not found.' });
      }
      const name = projects.find(row => row.id === input.id)!.name;
      value = { id: input.id, revision: 0, document: { name, metadata: {}, globalStart: null,
        stack: { name, metadata: {}, markers: [] }, tracks: [] } };
    }
    if (id === 'library.list') value = { items: [] };
    return Response.json({ ok: true, value });
  });
  const hook = runHook(() => {
    const session = useTools(api);
    const model = useProjects({ ...session, setSuccess: message => notices.push(message) }, () => undefined);
    return { ...model, refresh: session.refresh };
  });
  try {
    await hook.settle();
    assert.deepEqual(hook.current.list, projects);
    assert.deepEqual(cursors, [undefined, projects[49]!.id]);
    hook.current.select(projects[50]!.id);
    await hook.settle();
    assert.equal(hook.current.active?.id, projects[50]!.id);
    laterProjects = [];
    hook.current.refresh();
    await hook.settle();
    assert.equal(hook.current.active, undefined);
    assert.equal(hook.current.id, '');
    assert.deepEqual(notices, ['This project was deleted.']);
  } finally { hook.unmount(); await hook.settle(); }
});

for (const problem of ['offline', 'malformed', 'unavailable']) {
  test('a stale list and a failed read keep the selection during import: ' + problem, async () => {
    const id = '10000000-0000-4000-8000-000000000001';
    const document = { name: 'New', metadata: {}, globalStart: null,
      stack: { name: 'New', metadata: {}, markers: [] }, tracks: [] };
    const api = createApi(async (_, request) => {
      const tool = JSON.parse(String(request?.body)).id;
      if (tool === 'project.get') {
        if (problem === 'offline') throw new Error('offline');
        if (problem === 'unavailable') return Response.json({ ok: false, code: problem, message: 'Project not found.' });
      }
      const value = tool === 'project.import' ? { id, revision: 0, document } : tool === 'library.list' ? { items: [] } : [];
      return Response.json({ ok: true, value });
    });
    const hook = runHook(() => useProjects(useTools(api), () => undefined));
    try {
      await hook.settle();
      await hook.current.pickFile(new File(['{}'], 'new.json'));
      await hook.settle();
      assert.equal(hook.current.id, id);
      assert.ok(hook.current.failures[1]?.error);
    } finally { hook.unmount(); await hook.settle(); }
  });
}

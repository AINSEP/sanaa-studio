import assert from 'node:assert/strict';
import test from 'node:test';
import { saveToLibrary } from '../src/shared/chat-settings/attachments.js';
import type { Session } from '../src/shared/hooks.js';

/** A Library that records each import and refuses the names in `refused`. */
function library() {
  const names: string[] = [];
  const imports: unknown[] = [];
  const refused = new Set<string>();
  const assets = new Map<string, { id: string; trashedAt: string | null }>();
  const session = {
    api: {
      stage: async (file: File) => ({ uploadId: file.name }),
      invoke: async (_id: string, { id }: { id: string }) => ({ ok: true, value: assets.get(id) }),
    },
    invoke: async (tool: string, input: { id: string; name: string }) => {
      const { id, name } = input;
      imports.push({ tool, input });
      if (refused.has(name)) return undefined;
      names.push(name);
      assets.set(id, { id, trashedAt: null });
      return assets.get(id);
    },
    setNotice: () => undefined,
  } as unknown as Session;
  const files = ['first.png', 'second.png', 'third.png'].map(name => new File([name], name));
  const save = () => saveToLibrary(session, files, key => key);
  return { names, refused, assets, save, imports };
}

test('saving again after a partly refused save imports only the files still missing from the Library', async () => {
  const { names, refused, save, imports } = library();
  refused.add('second.png');
  assert.equal(await save(), false);
  assert.deepEqual(names, ['first.png']);
  refused.clear();
  assert.equal(await save(), true);
  assert.deepEqual(imports, ['first.png', 'second.png', 'second.png', 'third.png'].map(name => ({
    tool: 'asset.import', input: { id: name, uploadId: name, name, folderId: null },
  })));
  assert.deepEqual(names, ['first.png', 'second.png', 'third.png']);
});

test('after a completed save, saving the same files again imports them again', async () => {
  const { names, refused, save } = library();
  refused.add('third.png');
  assert.equal(await save(), false);
  refused.clear();
  assert.equal(await save(), true);
  names.length = 0;
  assert.equal(await save(), true);
  assert.deepEqual(names, ['first.png', 'second.png', 'third.png']);
});

test('a file sent to Trash between a refusal and the retry is imported again', async () => {
  const { names, refused, assets, save } = library();
  refused.add('third.png');
  assert.equal(await save(), false);
  assets.get('first.png')!.trashedAt = '2026-01-01T00:00:00.000Z';
  refused.clear();
  assert.equal(await save(), true);
  assert.deepEqual(names, ['first.png', 'second.png', 'first.png', 'third.png']);
});

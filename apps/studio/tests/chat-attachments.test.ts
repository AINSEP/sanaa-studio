import assert from 'node:assert/strict';
import test from 'node:test';
import { saveToLibrary } from '../src/shared/chat-settings/attachments.js';
import type { Session } from '../src/shared/hooks.js';

test('saving again after a partly refused save imports only the files still missing from the Library', async () => {
  const names: string[] = [];
  let refuse = true;
  const session = {
    api: { stage: async (file: File) => ({ uploadId: file.name }) },
    invoke: async (_id: string, input: { name: string }) => {
      if (refuse && input.name === 'second.png') return undefined;
      names.push(input.name);
      return {};
    },
    setNotice: () => undefined,
  } as unknown as Session;
  const files = ['first.png', 'second.png', 'third.png'].map(name => new File([name], name));
  assert.equal(await saveToLibrary(session, files, key => key), false);
  refuse = false;
  assert.equal(await saveToLibrary(session, files, key => key), true);
  assert.deepEqual(names, ['first.png', 'second.png', 'third.png']);
});

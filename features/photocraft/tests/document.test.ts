import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { documentDigest, type EditorDocument } from '@sanaa/contracts';
import { encode, keyedEditor } from '@sanaa/craft/testing/keyed';
import { createEditorDocument } from '../ui/document/index.js';

async function advance(context: TestContext, seconds: number) {
  for (let i = 0; i < seconds * 4; i++) {
    await new Promise<void>(resolve => setImmediate(resolve));
    context.mock.timers.tick(250);
  }
}

test('a slow PSD download after a swap keeps the edited picture open', async context => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const original = { name: 'Picture.psd', bytes: encode('original') };
  const next = { name: original.name, bytes: encode('cutout, blur, text and vignette') };
  let active: EditorDocument = original;
  const page = keyedEditor({
    opened: file => { active = file; },
    pressed(key) {
      if (key === 'C+o') page.pick();
      if (key === 'C+s') {
        const file = active;
        setTimeout(() => page.download(file.name, file.bytes), file === original ? 0 : 16_000);
      }
    },
  });
  const editor = createEditorDocument(page.frame);
  const expected = await documentDigest(original.bytes);
  const result = editor.replace({ expected, next }).catch((error: unknown) => error);
  await advance(context, 22);
  assert.deepEqual(await result, { replaced: true, saved: next });
  assert.deepEqual(active, next);
  assert.deepEqual(page.downloaded, []);
});

test('a missing save eventually reports the unanswered operation and restores downloads', async context => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const page = keyedEditor({ pressed() {} });
  const editor = createEditorDocument(page.frame);
  const result = editor.save().catch((error: unknown) => error);
  await advance(context, 45);
  assert.match(String(await result), /PhotoCraft did not answer.*save/i);
  page.download('Owner.psd', encode('manual'));
  assert.deepEqual(page.downloaded, ['Owner.psd']);
});

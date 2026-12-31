import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test, { type TestContext } from 'node:test';
import { documentDigest, type EditorDocument } from '@sanaa/contracts';
import { encode, keyedEditor } from '@sanaa/craft/testing/keyed';
import { createEditorDocument } from '../ui/document/index.js';

/** The digest during replacement finishes on a worker. Keep advancing the page clock until the call settles. */
async function answer(context: TestContext, request: Promise<unknown>) {
  let settled = false;
  const result = request.catch((error: unknown) => error).finally(() => { settled = true; });
  for (let tick = 0; tick < 500 && !settled; tick++) {
    await delay(1);
    context.mock.timers.tick(250);
  }
  assert.ok(settled, 'The editor call should finish within the simulated deadline.');
  return result;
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
  const result = await answer(context, editor.replace({ expected, next }));
  assert.deepEqual(result, { replaced: true, saved: next });
  assert.deepEqual(active, next);
  assert.deepEqual(page.downloaded, []);
});

test('a missing save eventually reports the unanswered operation and restores downloads', async context => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const page = keyedEditor({ pressed() {} });
  const editor = createEditorDocument(page.frame);
  const start = Date.now();
  const result = await answer(context, editor.save());
  assert.ok(Date.now() - start >= 30_000 && Date.now() - start <= 31_000);
  assert.match(String(result), /PhotoCraft did not answer.*save/i);
  page.download('Owner.psd', encode('manual'));
  assert.deepEqual(page.downloaded, ['Owner.psd']);
});

for (const slow of [false, true]) test('batch picker ' + (slow ? 'times out and restores the original' : 'can take longer than a normal open'), async context => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const original = { name: 'Picture.psd', bytes: encode('original') };
  const next = { name: original.name, bytes: encode('edited') };
  const tabs: EditorDocument[] = [original];
  let opens = 0;
  const page = keyedEditor({
    opened: file => { tabs.push(file); },
    pressed(key) {
      if (key === 'C+w') tabs.pop();
      if (key === 'C+s') page.download(tabs.at(-1)!.name, tabs.at(-1)!.bytes);
      if (key !== 'C+o') return;
      if (++opens > 1) page.pick();
      else if (!slow) setTimeout(() => page.pick(), 18_000);
    },
  });
  const expected = await documentDigest(original.bytes);
  const start = Date.now();
  const result = await answer(context, createEditorDocument(page.frame).replace({ expected, next, stepCount: slow ? 1000 : 5 }));
  if (slow) {
    assert.match(String(result), /took too long.*smaller edits/i);
    assert.doesNotMatch(String(result), /dialog/i);
    assert.ok(Date.now() - start < 55_000);
  } else assert.deepEqual(result, { replaced: true, saved: next });
  assert.deepEqual(tabs, [slow ? original : next]);
});

test('a batch waits for the extended save deadline and leaves an unanswered edit open', async context => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const original = { name: 'Picture.psd', bytes: encode('original') };
  const next = { name: original.name, bytes: encode('edited') };
  const tabs: EditorDocument[] = [original];
  let started = 0;
  const page = keyedEditor({
    opened: file => { tabs.push(file); },
    pressed(key) {
      if (key === 'C+w') tabs.pop();
      if (key === 'C+o') page.pick();
      if (key !== 'C+s') return;
      if (tabs.at(-1) === original) page.download(original.name, original.bytes);
      else started = Date.now();
    },
  });
  const expected = await documentDigest(original.bytes);
  const result = await answer(context, createEditorDocument(page.frame).replace({ expected, next, stepCount: 5 }));
  assert.ok(Date.now() - started >= 50_000 && Date.now() - started <= 51_000);
  assert.deepEqual(tabs, [next]);
  const waiting = (result as { waiting: string }).waiting;
  assert.match(waiting, /did not answer.*smaller edits/i);
  assert.deepEqual(result, { replaced: true, saved: next, waiting });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasEdits } from '../src/pages/canvas-edit-model.js';

test('an SVG file that cannot be read shows a notice instead of failing silently', async () => {
  const notices: string[] = [];
  const edits = canvasEdits({ t: (key: string) => key, interaction: { selection: [] }, save: async () => assert.fail('nothing to save'),
    session: { setNotice: (notice: string) => notices.push(notice) },
  } as unknown as Parameters<typeof canvasEdits>[0]);
  const file = Object.assign(new File(['<svg/>'], 'art.svg'), { text: () => Promise.reject(new Error('Permission denied')) });
  await edits.dropSvg(file, 'file rule');
  assert.deepEqual(notices, ['Studio could not read this SVG file. Choose the file again.']);
});

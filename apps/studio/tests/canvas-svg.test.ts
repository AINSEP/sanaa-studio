import assert from 'node:assert/strict';
import test from 'node:test';
import { svgImportLimit, svgImportMessage } from '@sanaa/contracts';
import { dictionaries } from '../src/i18n.js';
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

test('the SVG file rule names the limit that is enforced', async () => {
  const megabytes = svgImportLimit / 1_000_000;
  assert.match(svgImportMessage, new RegExp('\\b' + megabytes + ' MB\\b'));
  assert.equal((dictionaries.en as Record<string, string>)[svgImportMessage], svgImportMessage);
  const sent: unknown[] = [];
  const notices: string[] = [];
  const edits = canvasEdits({ t: (key: string) => key, interaction: { selection: [] },
    save: async (write: (next: object) => Promise<unknown>) => { await write({}); },
    session: { setNotice: (notice: string) => notices.push(notice), invoke: async (_tool: string, input: { svg: string }) => { sent.push(input.svg.length); } },
  } as unknown as Parameters<typeof canvasEdits>[0]);
  for (const size of [svgImportLimit, svgImportLimit + 1]) await edits.dropSvg(new File([' '.repeat(size)], 'art.svg'), svgImportMessage);
  assert.deepEqual([sent, notices], [[svgImportLimit], [svgImportMessage]]);
});

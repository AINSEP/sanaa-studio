import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import {
  anyCommandInput, compressInput, exportInput, inspectInput, mergeInput, ocrInput, pdfcraftEngineArtifact, pdfcraftManifest,
  pdfToolContracts, requireVisionOcr, splitInput,
} from '../index.js';
import { pdfCatalogs } from '../src/catalog.js';
import { pdfcraftCatalog } from '../testing/index.js';

const assetId = '82ecc759-0c0f-42c1-a857-aa243fceca3e';
const secondAsset = '4eb4f5fc-fb83-44a6-9aa8-f69988ae691e';
const edit = { id: '87c7f792-7044-43bf-bef4-b9220aaf42aa', assetId };

test('the pinned catalog is sorted and unique and describes each typed command', () => {
  assert.equal(pdfcraftCatalog.engine, 'pdfcraft-cli');
  assert.equal(pdfcraftCatalog.version, pdfcraftEngineArtifact.version);
  const ids = pdfcraftCatalog.commands.map(row => row.id);
  assert.ok(ids.length > 0);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  const live = ['open', 'look', 'edit', 'revert', 'save'].map(name => 'pdf.document.' + name);
  assert.deepEqual(pdfcraftManifest.tools, [...Object.keys(pdfToolContracts), 'pdf.list_commands', 'pdf.describe_command', 'pdf.job.get', 'pdf.job.cancel', ...live]);
  assert.equal(moduleManifest.parse(pdfcraftManifest).toolNamespace, 'pdf');
  for (const contract of Object.values(pdfToolContracts)) {
    assert.doesNotThrow(() => z.toJSONSchema(contract.input, { io: 'input' }));
    if ('command' in contract) {
      assert.ok(pdfcraftCatalog.commands.find(row => row.id === contract.command)?.params, contract.command);
    }
  }
});

test('the verified install build is for both macOS architectures', () => {
  const { artifacts } = engineArtifact.parse(pdfcraftEngineArtifact);
  assert.deepEqual(Object.keys(artifacts).sort(), ['darwin-arm64', 'darwin-x64', 'linux-x64']);
  assert.deepEqual(artifacts['darwin-arm64'], artifacts['darwin-x64']);
  assert.equal(artifacts['darwin-arm64']?.executable, 'pdfcraft-cli');
});

test('inspect, merge and compress take Library IDs and engine options', () => {
  const sources = [{ assetId, pages: '1-3, 6' }, { assetId: secondAsset }];
  assert.ok(inspectInput.safeParse({ assetId }).success);
  assert.ok(mergeInput.safeParse({ id: edit.id, sources, field_conflicts: 'rename' }).success);
  assert.ok(compressInput.safeParse(edit).success);
  assert.ok(!inspectInput.safeParse({ assetId: '/tmp/input.pdf' }).success);
  assert.ok(!mergeInput.safeParse({ id: edit.id, sources: [{ assetId }] }).success);
  assert.ok(!mergeInput.safeParse({ id: edit.id, sources: [{ assetId, pages: '1,\n3' }, sources[1]] }).success);
  assert.ok(!compressInput.safeParse({ ...edit, path: '/tmp/other.pdf' }).success);
});

test('split takes exactly one mode and export follows the catalog image limits', () => {
  for (const mode of [{ every: 2 }, { before: [2, 5] }, { bookmarks: true }, { max_mb: 2.5 }]) {
    assert.ok(splitInput.safeParse({ ...edit, ...mode }).success);
  }
  for (const mode of [{}, { every: 0 }, { before: [0] }, { bookmarks: false }, { max_mb: -1 }, { every: 2, before: [4] }]) {
    assert.ok(!splitInput.safeParse({ ...edit, ...mode }).success);
  }
  assert.ok(exportInput.safeParse({ ...edit, format: 'jpeg', pages: [1], dpi: 150, quality: 85 }).success);
  assert.ok(!exportInput.safeParse({ ...edit, format: 'webp' }).success);
  assert.ok(!exportInput.safeParse({ ...edit, format: 'png', dpi: 1201 }).success);
  assert.ok(!exportInput.safeParse({ ...edit, format: 'jpeg', quality: 0 }).success);
});

test('OCR accepts searchable output settings and requires macOS Vision', () => {
  assert.ok(ocrInput.safeParse({ ...edit, pages: [1], dpi: 300, skip_text_pages: false }).success);
  assert.ok(!ocrInput.safeParse({ ...edit, dpi: 601 }).success);
  for (const engine of ['auto', 'ocrs', 'tesseract']) {
    assert.ok(!ocrInput.safeParse({ ...edit, engine }).success);
  }
  for (const platform of ['linux', 'win32']) {
    assert.throws(() => requireVisionOcr({ platform, visionAvailable: true }), {
      code: 'unavailable', message: 'PdfCraft OCR requires macOS Vision.',
    });
  }
  assert.throws(() => requireVisionOcr({ platform: 'darwin', visionAvailable: false }), {
    code: 'unavailable', message: 'macOS Vision OCR is unavailable on this computer.',
  });
  assert.doesNotThrow(() => requireVisionOcr({ platform: 'darwin', visionAvailable: true }));
});

function step(params: Record<string, unknown>, command = 'edit.text') {
  return { command, params };
}

test('command steps allow text and staged paths and refuse paths in other fields', () => {
  const parse = (params: Record<string, unknown>) => anyCommandInput.safeParse({ ...edit, steps: [step(params)] });
  assert.ok(parse({ text: '/etc/passwd', name: 'Footnote' }).success);
  assert.ok(parse({ path: 'input/source.pdf' }).success);
  for (const name of ['/etc/passwd', '~/key', 'D:\\private.pdf', 'input/../secret', 'https://example.com']) {
    const result = parse({ data: [{ name }] });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0]?.path, ['steps', 0, 'params', 'data', 0, 'name']);
  }
});

test('command steps refuse hidden characters and engines that select non-Vision OCR', () => {
  for (const hidden of ['\u0000', '\u200b', '\u034f', '\ufe0f', '\ud800']) {
    assert.ok(!anyCommandInput.safeParse({ ...edit, steps: [step({ text: 'a' + hidden })] }).success);
    assert.ok(!anyCommandInput.safeParse({ ...edit, steps: [step({ ['text' + hidden]: 'a' })] }).success);
    assert.ok(!anyCommandInput.safeParse({ ...edit, steps: [step({}, 'file.properties' + hidden)] }).success);
  }
  for (const command of ['ocr.recognize', 'ocr.recognize_batch']) {
    assert.ok(!anyCommandInput.safeParse({ ...edit, steps: [step({}, command)] }).success);
  }
  assert.ok(anyCommandInput.safeParse({ ...edit, steps: [step({ doc: 1, review: 1 }, 'ocr.correct')] }).success);
});

test('command steps are bounded in count, UTF-8 bytes and depth', () => {
  const parse = (steps: ReturnType<typeof step>[]) => anyCommandInput.safeParse({ ...edit, steps });
  assert.ok(parse(Array.from({ length: 8 }, () => step({ doc: 1 }))).success);
  assert.ok(!parse([]).success);
  assert.ok(parse(Array.from({ length: 20 }, () => step({ doc: 1 }))).success);
  const belowStepLimit = step({ text: 'é'.repeat(55_000) });
  assert.ok(parse([belowStepLimit, belowStepLimit]).success);
  assert.ok(!parse(Array(5).fill(belowStepLimit)).success);
  assert.ok(!parse([step({ text: 'é'.repeat(62_000) })]).success);
  let nested: Record<string, unknown> = { text: 'Footnote' };
  for (let depth = 0; depth < 80; depth += 1) nested = { nested };
  assert.ok(!parse([step(nested)]).success);
});

test('undo and redo steps are refused toward pdf.document.revert, and listed as unable to run', () => {
  for (const command of ['edit.undo', 'edit.redo']) {
    const refused = anyCommandInput.safeParse({ ...edit, steps: [{ command, params: {} }] });
    assert.match(refused.error?.message ?? '', /pdf\.document\.revert/, command);
    assert.match(pdfCatalogs.listingFor(pdfcraftCatalog.version).byId.get(command)?.unavailable ?? '', /pdf\.document\.revert/, command);
  }
});

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  documentDigest, type EditorDocument, type LiveEditorDocument, type ModuleAsset, type ModuleContribution, type ModulePublication, type ModuleServices,
} from '@sanaa/contracts';
import { pdfcraftModule } from '../index.js';
import type { PdfEngine } from '../src/ports.js';

const assetId = '00000000-0000-4000-8000-000000000001';
const saveId = '00000000-0000-4000-8000-000000000002';
const text = (value: Uint8Array) => Buffer.from(value).toString();
const files = { read: (path: string) => readFile(path), write: (path: string, value: Uint8Array) => writeFile(path, value) };

/** An engine that appends each command to the document and pictures a page as its text. */
const engine = {
  presence: () => ({ ok: true }),
  inspect: async () => ({ assetId, mime: 'application/pdf', pages: 2, editable: true, encrypted: false, version: '1.7' }),
  edit: async ({ directory, sources, plan }: Parameters<PdfEngine['edit']>[0]) => {
    const source = text(await readFile(sources[0]!.path));
    const path = join(directory, 'result');
    await writeFile(path, plan.format === 'png' ? 'picture of ' + source : source + '+' + plan.steps[0]!.command);
    return { files: [{ path, key: 'pdf', extension: plan.format }] };
  },
} as unknown as PdfEngine;

function editorTab() {
  const tabs: EditorDocument[] = [];
  const shown: string[] = [];
  const editor: LiveEditorDocument = {
    open: async next => { tabs.push(next); },
    save: async () => tabs.at(-1)!,
    saved: async () => undefined,
    replace: async ({ expected, next }) => {
      if (await documentDigest(tabs.at(-1)!.bytes) !== expected) return { replaced: false, current: tabs.at(-1)! };
      tabs[tabs.length - 1] = next;
      return { replaced: true, saved: next };
    },
  };
  return { editor, shown, tabs, active: () => text(tabs.at(-1)!.bytes) };
}

function library(path: string, published: ModulePublication[]): ModuleServices {
  return {
    staging: async () => {
      const directory = await mkdtemp(join(tmpdir(), 'sanaa-pdf-'));
      return { directory, dispose: () => rm(directory, { recursive: true, force: true }) };
    },
    library: {
      read: async () => ({ assetId, name: 'Contract.pdf', path, mime: 'application/pdf' }) as ModuleAsset,
      publishMany: async ({ outputs }: { outputs: ModulePublication[] }) => {
        published.push(...outputs);
        return { assetIds: [saveId], notices: [] };
      },
    },
  } as unknown as ModuleServices;
}

type Answer = { content: { text: string; data?: string }[] };
type Tab = ReturnType<typeof editorTab>;
type Call = (name: string, input: object, caller?: 'agent' | 'owner') => Promise<unknown>;

/** The module's own document tools over an editor tab and a Library holding `Contract.pdf`. */
async function withDocuments(work: (context: { tab: Tab; published: ModulePublication[]; call: Call }) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-pdf-source-'));
  const controller = new AbortController();
  try {
    const path = join(root, 'Contract.pdf');
    await writeFile(path, 'contract');
    const tab = editorTab();
    const published: ModulePublication[] = [];
    const editors = { connect: async () => tab.editor, show: (id: string) => { tab.shown.push(id); } };
    const { tools } = pdfcraftModule({ engine, access: { editors, files } })
      .contribute({ services: library(path, published), signal: controller.signal }) as ModuleContribution;
    const call: Call = async (name, input, caller = 'agent') => tools.find(tool => tool.id === 'pdf.document.' + name)!.execute(input, { caller });
    await work({ tab, published, call });
  } finally {
    controller.abort();
    await rm(root, { recursive: true, force: true });
  }
}
const rotate = [{ command: 'page.rotate', params: {} }];
const state = ({ content }: Answer) => JSON.parse((JSON.parse(content[0]!.text) as { state: string }).state) as unknown;

test('open, edit, revert and save work on the document in the editor, and look pictures a page', () => withDocuments(async ({ tab, published, call }) => {
  await call('open', { assetId });
  const edited = await call('edit', { steps: rotate, page: 2 }) as Answer;
  assert.equal(tab.active(), 'contract+page.rotate');
  assert.deepEqual(state(edited), { page: 2, pages: 2 });
  const looked = await call('look', { page: 2 }) as Answer;
  assert.deepEqual(state(looked), { page: 2, pages: 2 });
  assert.equal(Buffer.from(looked.content[1]!.data!, 'base64').toString(), 'picture of contract+page.rotate');
  await assert.rejects(async () => call('look', { page: 3 }), /has 2 pages/);
  assert.deepEqual(state(await call('look', {}) as Answer), { page: 1, pages: 2 }, 'Without a page it is the first.');

  await call('revert', {});
  assert.equal(tab.active(), 'contract');
  await call('save', { id: saveId });
  assert.equal(published[0]!.name, 'Contract.pdf');
  assert.deepEqual(published[0]!.provenance.sourceIds, [assetId]);
}));

test('a PDF the AI opens is shown to the owner, as in every other Craft editor', () => withDocuments(async ({ tab, call }) => {
  await call('open', { assetId }, 'owner');
  assert.deepEqual(tab.shown, []);
  await call('open', { assetId });
  assert.deepEqual(tab.shown, ['pdfcraft']);
}));

test('an edit that cannot be pictured or recognizes text is refused before the open PDF changes', () => withDocuments(async ({ tab, call }) => {
  await call('open', { assetId });
  await assert.rejects(call('edit', { steps: rotate, page: 9 }), /has 2 pages/);
  await assert.rejects(call('edit', { steps: [{ command: 'ocr.recognize', params: {} }] }), /pdf\.ocr/);
  await assert.rejects(call('edit', { steps: [{ command: 'edit.undo', params: {} }] }), /pdf\.document\.revert/);
  assert.equal(tab.active(), 'contract');
}));

test('a PDF the editor saves without an extension is still filed as a PDF', () => withDocuments(async ({ tab, published, call }) => {
  tab.tabs.push({ name: 'Untitled', bytes: Buffer.from('new') });
  await call('save', { id: saveId });
  assert.equal(published[0]!.name, 'Untitled.pdf');
}));

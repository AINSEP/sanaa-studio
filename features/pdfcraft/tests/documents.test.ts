import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  documentDigest, type EditorDocument, type LiveEditorDocument, type ModuleAsset, type ModulePublication, type ModuleServices,
} from '@sanaa/contracts';
import { documentTools } from '../src/documents/tools.js';
import type { PdfEngine } from '../src/ports.js';

const assetId = '00000000-0000-4000-8000-000000000001';
const saveId = '00000000-0000-4000-8000-000000000002';
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array) => Buffer.from(value).toString();
const files = { read: (path: string) => readFile(path), write: (path: string, value: Uint8Array) => writeFile(path, value) };

/** An engine that appends each command to the document and pictures a page as its text. */
const engine = {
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
  return { editor, active: () => text(tabs.at(-1)!.bytes) };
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

test('open, edit, revert and save work on the document in the editor, and look pictures a page', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-pdf-source-'));
  try {
    const path = join(root, 'Contract.pdf');
    await writeFile(path, 'contract');
    const tab = editorTab();
    const published: ModulePublication[] = [];
    const { tools } = documentTools({
      engine, files, services: library(path, published), editors: { connect: async () => tab.editor },
      signal: new AbortController().signal, version: '0.23.2',
    });
    const call = (name: string, input: object) => tools.find(tool => tool.id === 'pdf.document.' + name)!.execute(input, { caller: 'agent' });

    await call('open', { assetId });
    await call('edit', { steps: [{ command: 'page.rotate', params: {} }] });
    assert.equal(tab.active(), 'contract+page.rotate');
    const looked = await call('look', { page: 2 }) as { content: { text?: string; data?: string }[] };
    assert.match(looked.content[0]!.text!, /"page":2,"pages":2/);
    assert.equal(Buffer.from(looked.content[1]!.data!, 'base64').toString(), 'picture of contract+page.rotate');
    await assert.rejects(async () => call('look', { page: 3 }), /has 2 pages/);

    await call('revert', {});
    assert.equal(tab.active(), 'contract');
    await call('save', { id: saveId });
    assert.equal(published[0]!.name, 'Contract.pdf');
    assert.deepEqual(published[0]!.provenance.sourceIds, [assetId]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

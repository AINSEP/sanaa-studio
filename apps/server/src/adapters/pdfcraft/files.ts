import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { engineJson } from '@sanaa/craft/output';
import { z } from 'zod';
import { documentSession, type DocumentSession } from '../craft/document.js';
import type { EngineLaunch, EngineLauncher } from '../craft/engine.js';
import type { MetadataCleaner } from '../craft/metadata.js';

const report = z.object({ steps: z.array(z.object({ result: z.array(z.unknown()) })) });
const pdfProbe = z.object({ pages: z.number().int().positive() });
const hidden = z.object({ categories: z.array(z.object({ category: z.string(), count: z.number().int().nonnegative() })) });
const launchMessages = {
  timeout: 'PdfCraft timed out.', overflow: 'PdfCraft produced too much output.', refused: 'PdfCraft could not read or clean the document.',
};
export type PdfFiles = {
  probe(path: string): Promise<{ pages: number } | undefined>;
  clean: MetadataCleaner;
};

/** Use the same pinned launch for Library filing and module PDF commands. */
export function pdfFiles({ root, launch }: { root: string; launch: EngineLauncher }): PdfFiles {
  return {
    async probe(path) {
      try { return await probeStaged({ root, path, launch }); }
      catch { return undefined; }
    },
    clean: async input => stripPdf({ input, launch }),
  };
}

async function probeStaged({ root, path, launch }: { root: string; path: string; launch: EngineLauncher }) {
  const work = join(root, 'work', 'pdf-probes');
  await mkdir(work, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(work, 'probe-'));
  try {
    const session = await documentSession({ directory, signal: AbortSignal.timeout(15_000), diskBytes: launch.limits?.diskBytes });
    const source = await session.stage({ source: { path, mime: 'application/pdf' }, name: 'source.pdf' });
    return engineJson(await pdfRunner(await launch(), session)(['info', source], true), pdfProbe);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function stripPdf({ input, launch }: { input: Parameters<MetadataCleaner>[0]; launch: EngineLauncher }) {
  const { directory } = input;
  const session = await documentSession({ directory, signal: AbortSignal.timeout(120_000), diskBytes: launch.limits?.diskBytes });
  const source = await session.stage({ source: { path: input.source, mime: 'application/pdf' }, name: 'source.pdf' });
  const output = session.output('clean.pdf');
  const script = join(session.folders.home, 'metadata.json');
  const run = pdfRunner(await launch(), session);
  // A fresh 0.23.2 batch session assigns document 1 to its first open.
  const doc = 1;
  const open = { tool: 'doc_open', args: { path: source } };
  const info = { tool: 'doc_hidden_info', args: { doc } };
  const before = (await runScript({ run, script, root: dirname(session.folders.input), steps: [open, info] }))[1];
  if (!hasMetadata(before)) return input.source;
  const clean = { tool: 'doc_remove_hidden', args: { doc, categories: ['metadata'] } };
  const save = { tool: 'doc_save', args: { doc, path: output } };
  const after = (await runScript({ run, script, root: dirname(session.folders.input), steps: [open, clean, info, save] }))[2];
  if (hasMetadata(after)) throw new Error('PdfCraft left document metadata behind.');
  await session.validate({ path: output, mime: 'application/pdf' });
  await rename(output, input.output);
  return input.output;
}

function hasMetadata(result: unknown) {
  return engineJson(JSON.stringify(result) ?? '', hidden).categories.some(category => category.category === 'metadata' && category.count > 0);
}

function pdfRunner({ command, confinement }: EngineLaunch, session: DocumentSession) {
  return (args: string[], readOnly?: boolean) => session.runExternal({
    command, args, timeout: 120_000, label: 'PdfCraft', maxStdout: 1024 * 1024, messages: launchMessages,
  }, confinement, readOnly ? 'read' : 'staging');
}

async function runScript({ run, script, root, steps }: { run: ReturnType<typeof pdfRunner>; script: string; root: string; steps: object[] }) {
  await writeFile(script, JSON.stringify(steps), { mode: 0o600 });
  const raw = await run(['run', '--script', script, '--root', root, '--report']);
  return engineJson(raw, report).steps.map(step => step.result[0]);
}

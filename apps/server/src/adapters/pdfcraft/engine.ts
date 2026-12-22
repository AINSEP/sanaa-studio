import { basename, join } from 'node:path';
import { Refusal, type CraftRelease, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { engineJson } from '@sanaa/craft/output';
import type { PdfFormat, PdfInspection, PdfJobInput } from '@sanaa/pdfcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { documentFiles } from '../craft/files.js';
import type { HeadlessProtocol } from '../craft/headless.js';

const protocol = {
  label: 'PdfCraft', serverName: 'pdfcraft',
  args: ({ input, output }) => ['mcp', '--automation-read-root', input, '--automation-write-root', output],
  messages: { timeout: 'PdfCraft took too long.', overflow: 'PdfCraft printed too much output.', refused: 'PdfCraft stopped.' },
  catalog: { name: 'command_list', arguments: {} },
} satisfies HeadlessProtocol;
const files = { pdf: { extension: 'pdf', mime: 'application/pdf' }, png: { extension: 'png', mime: 'image/png' },
  jpeg: { extension: 'jpg', mime: 'image/jpeg' } } as const;
const opened = z.object({ doc: z.int().positive() });
const properties = z.object({
  document: z.object({ pages: z.int().nonnegative(), editable: z.boolean(), encrypted: z.boolean() }),
  pdf_version: z.string(),
});
const writtenFiles = z.object({ files: z.array(z.union([z.string(), z.object({ path: z.string() })])) });
const compression = z.object({ written: z.boolean() });
type Work = DocumentEdit<PdfJobInput, PdfFormat>;
type Commands = Parameters<Parameters<EngineSession['run']>[0]>[0];

export function createPdfcraftEngine(options: EngineOptions, release: CraftRelease) {
  const engine = createDocumentEngine<PdfJobInput, string, PdfInspection, PdfFormat>({
    options, program: { release, protocol, command: { tool: 'command_run', key: 'id' } }, inspect, edit,
  });
  return Object.assign(engine, { files: documentFiles });
}

async function stagePdf(source: ModuleAsset | undefined, session: EngineSession, name = 'source.pdf') {
  if (!source || source.mime !== 'application/pdf') throw new Refusal('invalid_input', 'Choose a PDF from the Library.');
  return session.stage({ source, name });
}

async function openPdf(commands: Commands, path: string) {
  return engineJson(await commands.tool('doc_open', { path }, 'Open the staged PDF'), opened).doc;
}

async function inspect(work: DocumentWork<string>, session: EngineSession): Promise<PdfInspection> {
  const [source] = work.sources;
  const path = await stagePdf(source, session);
  return session.run(async commands => {
    const doc = await openPdf(commands, path);
    const result = engineJson(await commands.command({ command: 'file.properties', params: { doc } }), properties);
    return { assetId: work.input, mime: 'application/pdf', ...result.document, version: result.pdf_version };
  });
}

async function edit(work: Work, session: EngineSession) {
  const { operation, format } = work.plan;
  const file = files[format];
  if (operation === 'pdf.split' || operation === 'pdf.export') return directoryEdit(work, session);

  const path = session.output('result.' + file.extension);
  const texts = operation === 'pdf.merge' ? await merge(work, session, path) : await writeOne(work, session, path);
  return { files: [{ ...file, path, key: 'pdf' }], texts };
}

async function merge(work: Work, session: EngineSession, out: string) {
  const paths: string[] = [];
  for (const [index, source] of work.sources.entries()) paths.push(await stagePdf(source, session, 'source-' + (index + 1) + '.pdf'));
  const steps = work.plan.steps.map(step => ({ ...step, params: { ...step.params, paths, out } }));
  return session.run(commands => runSteps({ ...work, steps }, commands));
}

async function writeOne(work: Work, session: EngineSession, path: string) {
  const staged = await stagePdf(work.sources[0], session);
  const { operation, input } = work.plan;
  return session.run(async commands => {
    const doc = await openPdf(commands, staged);
    const steps = work.plan.steps.map(step => ({
      ...step,
      params: operation === 'pdf.compress' ? { ...step.params, doc, path }
        : input.documentCommands?.has(step.command) ? { doc, ...step.params } : step.params,
    }));
    const texts = await runSteps({ ...work, steps }, commands);
    if (operation === 'pdf.run_command') await commands.tool('doc_save', { doc, path, full: true }, 'Save the new PDF');
    if (operation === 'pdf.compress' && !engineJson(texts[0] ?? '', compression).written) {
      throw new Refusal('invalid_input', 'PdfCraft could not make this PDF smaller. The original is unchanged.');
    }
    return texts;
  });
}

async function directoryEdit(work: Work, session: EngineSession) {
  const staged = await stagePdf(work.sources[0], session);
  const folder = session.output('pages');
  const [step] = work.plan.steps;
  if (!step) throw new Error('PdfCraft expected a page operation.');
  const { names, texts } = await session.run(async commands => {
    const doc = await openPdf(commands, staged);
    const key = work.plan.operation === 'pdf.split' ? 'out_dir' : 'folder';
    const text = await commands.command({ ...step, params: { ...step.params, doc, [key]: folder } });
    work.progress(0.5);
    return { names: reportedNames(text, folder), texts: [commands.redact(text)] };
  });
  const file = files[work.plan.format];
  const collected = await session.collect('pages', file.mime);
  return { files: orderFiles({ names, collected, file, suffix: work.plan.suffix }), texts };
}

function reportedNames(text: string, folder: string): string[] {
  const { files } = engineJson(text, writtenFiles);
  return [...new Set(files.map(file => {
    const path = typeof file === 'string' ? file : file.path;
    const name = basename(path);
    if (join(folder, name) !== path) throw new Error('PdfCraft reported a file outside its page export folder.');
    return name;
  }))];
}

function orderFiles({ names, collected, file, suffix }: {
  names: string[]; collected: string[]; file: typeof files[PdfFormat]; suffix: string;
}) {
  const paths = new Map(collected.map(path => [basename(path), path]));
  if (names.length !== paths.size) throw new Error('PdfCraft reported a different set of files than it saved.');
  return names.map((key, index) => {
    const path = paths.get(key);
    if (!path) throw new Error('PdfCraft reported a file it did not save.');
    return { ...file, path, key, suffix: names.length > 1 ? suffix + '-' + (index + 1) : suffix };
  });
}

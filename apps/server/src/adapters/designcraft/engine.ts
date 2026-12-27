import { basename, extname } from 'node:path';
import { z } from 'zod';
import { Refusal, type Asset, type CraftRelease } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { newDocument } from '@sanaa/craft/new-document';
import type { CraftStep } from '@sanaa/craft/ports';
import { engineJson, inspectionResult } from '@sanaa/craft/output';
import { outputName } from '@sanaa/craft/plan';
import { designSourceExtension, type DesignCraftEdit, type DesignCraftFormat, type DesignCraftInspect } from '@sanaa/designcraft/contracts';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import type { HeadlessProtocol } from '../craft/headless.js';
import { pinnedProtocol } from '../craft/pinned.js';

const outputMimes: Record<DesignCraftFormat, Asset['mime']> = {
  designcraft: 'application/x-craft-project', idml: 'application/vnd.adobe.indesign-idml-package', pdf: 'application/pdf', png: 'image/png',
};

export function createDesigncraftEngine(options: EngineOptions, release: CraftRelease) {
  const protocol: HeadlessProtocol = {
    ...pinnedProtocol({ release, label: 'DesignCraft' }),
    args: ({ input, output }) => ['mcp', '--automation-read-root', input, '--automation-write-root', output],
    catalog: { name: 'list_commands', arguments: { enabledOnly: false } },
  };
  return createDocumentEngine({
    options, program: { release, protocol, command: { tool: 'execute', key: 'command' } },
    inspect, edit,
  });
}

async function inspect({ input, sources }: DocumentWork<DesignCraftInspect>, session: EngineSession) {
  const { path } = await stage(sources, session);
  return session.run(async commands => {
    engineJson(commands.redact(await commands.command({ command: 'file.open', params: { path } })));
    const text = await commands.command({ command: 'document.inspect', params: {} });
    const result = engineJson(commands.redact(text));
    return { assetId: input.assetId, ...inspectionResult(commands.redact(JSON.stringify(result, null, 2))) };
  });
}

type Edit = DocumentEdit<DesignCraftEdit, DesignCraftFormat>;

/** How the job gets its document and what the saved one is called. */
async function starting({ plan, sources }: Edit, session: EngineSession) {
  if (plan.input === 'create') {
    const { step, name, named } = newDocument(plan, 'designcraft', 'Layout');
    return { step, naming: { name, named } };
  }
  const { path, name } = await stage(sources, session);
  const output = outputName({ source: name.replace(/\.designcraft$/iu, ''), suffix: plan.suffix, extension: plan.format, fallback: 'document' });
  return { step: { command: 'file.open', params: { path } }, naming: { name: output } };
}

async function edit(work: Edit, session: EngineSession) {
  const { plan } = work;
  const { step, naming } = await starting(work, session);
  const path = session.output('result.' + plan.format);
  const { steps, folders } = batchFolders(plan.steps, session);
  const { texts, notices } = await script({ work, first: step, path, steps }, session);
  const mime = outputMimes[plan.format];
  const native = plan.format === 'designcraft' ? 'designcraft' : undefined;
  const document = { path, mime, native, key: 'result', extension: plan.format, ...naming };
  return { files: [document, ...await batchFiles(folders, session)], texts, notices };
}

const batchMimes: Partial<Record<string, Asset['mime']>> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

/**
 * Without a folder, file.exportBatch returns every file's bytes in one reply, past what Studio reads; files saved in any
 * other folder are dropped with the job. So each batch gets a folder in the job's output, and its files are collected.
 */
function batchFolders(steps: readonly CraftStep[], session: EngineSession) {
  const folders: string[] = [];
  const placed = steps.map(step => {
    if (step.command !== 'file.exportBatch' || step.params.dryRun === true) return step;
    const folder = 'batch-' + (folders.length + 1);
    folders.push(folder);
    return { ...step, params: { ...step.params, dir: session.output(folder) } };
  });
  return { steps: placed, folders };
}

async function batchFiles(folders: readonly string[], session: EngineSession) {
  const files = [];
  for (const folder of folders) {
    for (const { path, name } of await session.collectTree(folder, batchMime)) {
      files.push({ path, mime: batchMime(name), key: basename(path), extension: extname(name).slice(1), name: name.slice(-160) });
    }
  }
  // The job saves at most 640 files, and the document is one of them.
  if (files.length > 639) throw new Refusal('invalid_input', 'Export at most 639 files in one job.');
  return files;
}

function batchMime(file: string): Asset['mime'] {
  const mime = batchMimes[extname(file).toLowerCase()];
  if (!mime) throw new Error('DesignCraft saved a file of an unexpected type.');
  return mime;
}

async function stage(sources: DocumentWork<unknown>['sources'], session: EngineSession) {
  const [source] = sources;
  if (!source) throw new Refusal('invalid_input', 'Choose a Library file that DesignCraft can open.');
  const extension = designSourceExtension(source);
  const path = await session.stage({ source, name: 'source.' + extension, native: extension === 'designcraft' ? 'designcraft' : undefined });
  return { path, name: source.name };
}

function script({ work, first, path, steps }: { work: Edit; first: CraftStep; path: string; steps: readonly CraftStep[] }, session: EngineSession) {
  const { plan, signal, progress } = work;
  return session.run(async commands => {
    engineJson(commands.redact(await commands.command(first)));
    const texts = steps.length ? await runSteps({ steps, signal, progress }, commands) : undefined;
    const exporter = plan.format === 'png' ? 'file.exportPng' : 'file.exportPdf';
    const command = plan.input === 'export' ? exporter : 'file.saveAs';
    const idml = plan.format === 'idml';
    const notices = idml ? await idmlNotices(commands) : [];
    // A new layout's request holds file.new's settings, not the save command's.
    const params = { ...(plan.input === 'create' ? {} : plan.request), path, ...(idml ? { allowLoss: true } : {}) };
    engineJson(commands.redact(await commands.command({ command, params })));
    return { texts, notices };
  });
}

const losses = z.object({ editorialNotes: z.int().nonnegative(), endnotes: z.int().nonnegative() });

async function idmlNotices(commands: Parameters<Parameters<EngineSession['run']>[0]>[0]) {
  const text = await commands.command({ command: 'file.idmlLosses', params: {} });
  const { editorialNotes, endnotes } = engineJson(commands.redact(text), losses);
  const notices: string[] = [];
  if (editorialNotes) notices.push('IDML discarded editorial notes: ' + editorialNotes + '.');
  if (endnotes) notices.push('IDML converted endnotes to plain text: ' + endnotes + '.');
  return notices;
}

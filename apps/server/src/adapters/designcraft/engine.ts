import { z } from 'zod';
import { Refusal, type Asset, type CraftRelease } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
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

async function edit(work: Edit, session: EngineSession) {
  const { plan, sources } = work;
  const { path: source, name } = await stage(sources, session);
  const path = session.output('result.' + plan.format);
  const { texts, notices } = await script({ work, source, path }, session);
  const mime = outputMimes[plan.format];
  const native = plan.format === 'designcraft' ? 'designcraft' : undefined;
  const output = outputName({ source: name.replace(/\.designcraft$/iu, ''), suffix: plan.suffix, extension: plan.format, fallback: 'document' });
  return { files: [{ path, mime, native, key: 'result', extension: plan.format, name: output }], texts, notices };
}

async function stage(sources: DocumentWork<unknown>['sources'], session: EngineSession) {
  const [source] = sources;
  if (!source) throw new Refusal('invalid_input', 'Choose a Library file that DesignCraft can open.');
  const extension = designSourceExtension(source);
  const path = await session.stage({ source, name: 'source.' + extension, native: extension === 'designcraft' ? 'designcraft' : undefined });
  return { path, name: source.name };
}

function script({ work, source, path }: { work: Edit; source: string; path: string }, session: EngineSession) {
  const { plan, signal, progress } = work;
  return session.run(async commands => {
    engineJson(commands.redact(await commands.command({ command: 'file.open', params: { path: source } })));
    const texts = plan.input === 'run_command' ? await runSteps({ steps: plan.steps, signal, progress }, commands) : undefined;
    const exporter = plan.format === 'png' ? 'file.exportPng' : 'file.exportPdf';
    const command = plan.input === 'export' ? exporter : 'file.saveAs';
    const idml = plan.format === 'idml';
    const notices = idml ? await idmlNotices(commands) : [];
    const params = { ...plan.request, path, ...(idml ? { allowLoss: true } : {}) };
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

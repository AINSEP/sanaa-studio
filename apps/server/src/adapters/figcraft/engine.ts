import { Refusal, type Asset, type CraftRelease } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { engineJson, inspectionResult } from '@sanaa/craft/output';
import { outputName } from '@sanaa/craft/plan';
import { figSourceExtension, type FigCraftEdit, type FigCraftFormat, type FigCraftInspect } from '@sanaa/figcraft/contracts';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { pinnedProtocol } from '../craft/pinned.js';

const outputMimes: Record<FigCraftFormat, Asset['mime']> = {
  figcraft: 'application/x-craft-project', json: 'application/json', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf', xml: 'application/xml',
  fig: 'application/x-figma', penpot: 'application/x-penpot',
};

export function createFigcraftEngine(options: EngineOptions, release: CraftRelease) {
  const protocol = { ...pinnedProtocol({ release, label: 'FigCraft' }), catalog: { name: 'list_commands', arguments: { brief: false } } };
  return createDocumentEngine({
    options, program: { release, protocol, command: { tool: 'run_command', key: 'command' } },
    inspect, edit,
  });
}

async function inspect({ input, sources }: DocumentWork<FigCraftInspect>, session: EngineSession) {
  const { assetId, ...params } = input;
  const { path } = await stage(sources, session);
  return session.run(async commands => {
    const open = await commands.command({ command: 'file.open', params: { path } });
    engineJson(commands.redact(open));
    const text = await commands.command({ command: 'inspect.designContext', params });
    const result = engineJson(commands.redact(text));
    return { assetId, ...inspectionResult(commands.redact(JSON.stringify(result, null, 2))) };
  });
}

type Edit = DocumentEdit<FigCraftEdit, FigCraftFormat>;

async function edit(work: Edit, session: EngineSession) {
  const { plan, sources } = work;
  const { path: source, name } = await stage(sources, session);
  const path = session.output('result.' + plan.format);
  const mime = outputMimes[plan.format];
  const native = plan.format === 'figcraft' ? 'figcraft' : undefined;
  let texts: readonly string[] | undefined;
  if (plan.input === 'convert') await convert({ source, path, strict: plan.request.strict === true }, session);
  else texts = await script({ work, source, path }, session);
  const output = outputName({ source: name.replace(/\.(figcraft|penpot)$/iu, ''), suffix: plan.suffix, extension: plan.format, fallback: 'document' });
  return { files: [{ path, mime, native, key: 'result', extension: plan.format, name: output }], texts };
}

async function stage(sources: DocumentWork<unknown>['sources'], session: EngineSession) {
  const [source] = sources;
  if (!source) throw new Refusal('invalid_input', 'Choose a Library file that FigCraft can open.');
  const extension = figSourceExtension(source);
  const path = await session.stage({ source, name: 'source.' + extension, native: extension === 'figcraft' ? 'figcraft' : undefined });
  return { path, name: source.name };
}

async function convert({ source, path, strict }: { source: string; path: string; strict: boolean }, session: EngineSession) {
  const { input, output } = session.folders;
  const args = ['convert', source, path, ...strict ? ['--strict'] : [], '--automation-read-root', input, '--automation-write-root', output];
  await session.cli({ args, label: 'FigCraft', timeout: 120_000, maxStdout: 1024 * 1024,
    messages: { timeout: 'FigCraft conversion took too long.', overflow: 'FigCraft conversion returned too much output.', refused: 'FigCraft could not convert this file.' } });
}

function script({ work, source, path }: { work: Edit; source: string; path: string }, session: EngineSession) {
  const { plan, signal, progress } = work;
  return session.run(async commands => {
    engineJson(commands.redact(await commands.command({ command: 'file.open', params: { path: source } })));
    if (plan.input === 'export') {
      engineJson(commands.redact(await commands.command({ command: 'file.export', params: { ...plan.request, format: plan.format, path } })));
      return undefined;
    }
    const texts = await runSteps({ steps: plan.steps, signal, progress }, commands);
    engineJson(commands.redact(await commands.command({ command: 'file.saveAs', params: { path } })));
    return texts;
  });
}

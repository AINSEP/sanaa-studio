import { basename, relative } from 'node:path';
import { Refusal, type CraftRelease, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentEdit } from '@sanaa/craft/document';
import { fieldProblem } from '@sanaa/craft/hygiene';
import { engineJson, inspectionResult } from '@sanaa/craft/output';
import { projectName } from '@sanaa/craft/plan';
import type { MaterialEdit, MaterialInspect } from '@sanaa/materialcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { pinnedProtocol } from '../craft/pinned.js';

const mimes = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' } as const;
const writtenFiles = z.object({ files: z.array(z.string().min(1).max(255)).max(640) });
type Inspection = ReturnType<typeof inspectionResult>;
type Commands = Parameters<Parameters<EngineSession['run']>[0]>[0];
type Work = DocumentEdit<MaterialEdit>;

export function createMaterialcraftEngine({ release, ...options }: EngineOptions & { release: CraftRelease }) {
  const protocol = pinnedProtocol({ label: 'MaterialCraft', release });
  return createDocumentEngine<MaterialEdit, MaterialInspect, Inspection>({
    options, program: { release, protocol, command: { tool: 'command_run', key: 'id' } },
    async inspect({ sources, input }, session) {
      const source = await stagePackage(session, sources[0]);
      return session.run(async commands => {
        await openPackage(commands, source);
        const { graph } = input;
        if (graph !== undefined) {
          const reply = await commands.command({ command: 'graph.open', params: { graph } }, 'Open graph');
          engineJson(commands.redact(reply));
        }
        const text = commands.redact(await commands.tool('session_inspect', {}, 'Inspect material'));
        engineJson(text);
        return inspectionResult(text);
      });
    },
    edit(work, session) {
      const { input } = work.plan;
      if (input.kind === 'preview') return preview(work, session);
      return input.kind === 'bake' ? bake(work, session, input.settings) : savePackage(work, session);
    },
  });
}

/** The package on MaterialCraft's own 3D preview scene, rendered without a graphics card. */
async function preview({ sources: [source] }: Work, session: EngineSession) {
  const name = source?.name.toLowerCase().endsWith('.sbs') ? 'sbs' : 'mcraft';
  if (!source) throw new Refusal('invalid_input', 'Choose a MaterialCraft package from the Library.');
  const staged = await session.stage({ source, name: 'source.' + name, native: 'materialcraft' });
  const path = session.output('preview.png');
  await session.cli({
    args: ['render', staged, path, '--size', '800x600'], label: 'MaterialCraft', timeout: 120_000, maxStdout: 64 * 1024,
    messages: { timeout: 'MaterialCraft took too long to render.', overflow: 'MaterialCraft said too much while rendering.', refused: 'MaterialCraft could not render this material.' },
  });
  return { files: [{ path, mime: mimes.png, extension: 'png', key: 'preview' }] };
}

async function savePackage({ plan, sources, signal, progress }: Work, session: EngineSession) {
  const { input } = plan;
  const source = input.kind === 'generate' ? undefined : await stagePackage(session, sources[0]);
  const path = session.output('result.mcraft');
  const texts = await session.run(async commands => {
    if (source) await openPackage(commands, source);
    if (input.kind === 'generate') {
      const reply = await commands.command({ command: 'file.new', params: input.settings }, 'Create graph');
      engineJson(commands.redact(reply));
    }
    const texts = plan.steps.length ? await runSteps({ steps: plan.steps, signal, progress }, commands) : undefined;
    const reply = await commands.tool('package_save', { path: wirePath(session.folders.output, path) }, 'Save material');
    engineJson(commands.redact(reply));
    return texts;
  });
  const name = input.kind === 'generate' ? projectName(input.settings.name, 'mcraft') : undefined;
  return { files: [{ path, name, extension: 'mcraft', mime: 'application/x-craft-project' as const, native: 'materialcraft', key: 'package' }], texts };
}

async function bake({ sources }: Work, session: EngineSession, settings: Extract<MaterialEdit, { kind: 'bake' }>['settings']) {
  const source = await stagePackage(session, sources[0]);
  const directory = 'maps';
  const dir = wirePath(session.folders.output, session.output(directory));
  const expected = await session.run(async commands => {
    await openPackage(commands, source);
    const reply = await commands.tool('outputs_export', { ...settings, dir }, 'Bake material maps');
    return engineJson(commands.redact(reply), writtenFiles).files.toSorted();
  });
  if (!expected.length) throw new Refusal('invalid_input', 'This graph has no connected outputs to bake.');
  const extension = settings.format;
  const mime = mimes[extension];
  const files = (await session.collect(directory, mime)).map(path => mapFile({ path, mime, extension }));
  if (files.length !== expected.length || files.some(({ key }, index) => dir + '/' + key !== expected[index])) {
    throw new Error('MaterialCraft did not write the reported set of maps.');
  }
  return { files };
}

function mapFile({ path, mime, extension }: { path: string; mime: typeof mimes[keyof typeof mimes]; extension: string }) {
  const key = basename(path);
  if (fieldProblem(key) || !key.endsWith('.' + extension)) throw new Error('MaterialCraft returned an unexpected map file name.');
  return { path, mime, extension, key, suffix: key.slice(0, -(extension.length + 1)).slice(0, 45) || 'map' };
}

async function stagePackage(session: EngineSession, source: ModuleAsset | undefined) {
  if (!source) throw new Refusal('invalid_input', 'Choose a MaterialCraft package from the Library.');
  const extension = source.name.toLowerCase().endsWith('.sbs') ? 'sbs' : 'mcraft';
  const path = await session.stage({ source, name: 'source.' + extension, native: 'materialcraft' });
  return wirePath(session.folders.input, path);
}

/** The pinned engine accepts workspace-relative paths only. Derive them from harness-owned absolute paths. */
function wirePath(root: string, path: string) {
  const name = relative(root, path);
  if (!name || name === '.' || name === '..' || basename(name) !== name || name.includes('\\')) {
    throw new Error('MaterialCraft requires a file or directory directly below its workspace root.');
  }
  return name;
}

async function openPackage(commands: Commands, path: string) {
  const reply = await commands.tool('package_open', { path }, 'Open material');
  engineJson(commands.redact(reply));
}

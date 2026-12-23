import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import { Refusal, type CraftRelease, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { projectName } from '@sanaa/craft/plan';
import type { TextureEdit, TextureFormat } from '@sanaa/texturecraft/contracts';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { pinnedProtocol } from '../craft/pinned.js';

const projectMime = 'application/x-craft-project' as const;
const imageMime = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const;

export function createTexturecraftEngine(options: EngineOptions & { release: CraftRelease }) {
  const { release } = options;
  const protocol = pinnedProtocol({ release, label: 'TextureCraft' });
  return createDocumentEngine<TextureEdit, Record<string, never>, string, TextureFormat>({
    options,
    program: { release, protocol: {
      ...protocol,
      args: ({ input, output }) => ['mcp', '--headless', '--read-root', input, '--write-root', output, '--no-prefs', '--gpu-raytracing', 'false'],
    }, command: { tool: 'command_run', key: 'id' } },
    inspect: inspectProject,
    edit: editProject,
  });
}

function stageProject(source: ModuleAsset, session: EngineSession) {
  return session.stage({ source, name: 'source.tcraft', native: 'texturecraft' });
}

async function inspectProject({ sources: [source] }: DocumentWork<Record<string, never>>, session: EngineSession) {
  if (!source) throw new Refusal('invalid_input', 'Choose a TextureCraft project from the Library.');
  const path = await stageProject(source, session);
  return session.run(async commands => {
    await commands.tool('project_open', { path: basename(path) }, 'Open the project');
    const text = await commands.command({ command: 'project.inspect', params: {} }, 'Inspect the project');
    return commands.redact(text);
  });
}

async function editProject(work: DocumentEdit<TextureEdit, TextureFormat>, session: EngineSession) {
  const [source] = work.sources;
  const staged = source && await stageProject(source, session);
  const { format, input, steps } = work.plan;
  if (input.preview && staged) return preview(staged, session);
  const name = randomUUID() + (format === 'tcraft' ? '.tcraft' : '');
  const path = session.output(name);
  const texts = await session.run(async commands => {
    if (staged) await commands.tool('project_open', { path: basename(staged) }, 'Open the project');
    const results = await runSteps({ ...work, steps }, commands);
    if (format === 'tcraft') await writeWorkspace(path, target => commands.tool('project_save', { path: target }, 'Save the project'));
    else await writeWorkspace(path, dir => commands.tool('textures_export', { ...input.exportParams, dir, format }, 'Export texture maps'));
    return results;
  });
  if (format !== 'tcraft') return { files: await rasterFiles(session, name, format), texts };
  return { files: [{ path, mime: projectMime, native: 'texturecraft', extension: 'tcraft', key: 'project',
    name: source ? undefined : projectName(work.plan.request.name, 'tcraft') ?? 'TextureCraft project.tcraft',
    named: !source && projectName(work.plan.request.name, 'tcraft') !== undefined }], texts };
}

/** The project's mesh from its default camera, path traced on the processor so no graphics card is needed. */
async function preview(project: string, session: EngineSession) {
  const path = session.output('preview.png');
  await session.cli({
    args: ['render', project, path, '--samples', '16', '--cpu', '--size', '800x600', '--no-prefs'],
    label: 'TextureCraft', timeout: 120_000, maxStdout: 64 * 1024,
    messages: { timeout: 'TextureCraft took too long to render.', overflow: 'TextureCraft said too much while rendering.', refused: 'TextureCraft could not render this project.' },
  });
  return { files: [{ path, mime: imageMime.png, extension: 'png', key: 'preview' }] };
}

/** The pinned workspace resolver can require a name relative to its write root, independent of cwd. */
async function writeWorkspace(path: string, write: (target: string) => Promise<string>) {
  try { await write(path); }
  catch (error) {
    if (!(error instanceof Refusal) || error.code !== 'invalid_input' || !error.message.includes('path rejected (absolute):')) throw error;
    await write(basename(path));
  }
}

async function rasterFiles(session: EngineSession, name: string, format: keyof typeof imageMime) {
  const mime = imageMime[format];
  return (await session.collect(name, mime)).map(path => ({
    path, mime, key: basename(path), extension: extname(path).slice(1), name: basename(path).slice(0, 160),
  }));
}

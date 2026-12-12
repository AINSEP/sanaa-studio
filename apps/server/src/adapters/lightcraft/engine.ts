import { Refusal, type CraftRelease, type ModuleAsset } from '@sanaa/contracts';
import { engineJson } from '@sanaa/craft/output';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import type { LightFormat, LightInspection } from '@sanaa/lightcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import type { HeadlessProtocol } from '../craft/headless.js';

const protocol = {
  label: 'LightCraft', serverName: 'lightcraft', args: () => ['mcp', '--headless'],
  messages: { timeout: 'LightCraft took too long.', overflow: 'LightCraft printed too much output.', refused: 'LightCraft stopped.' },
  catalog: { name: 'command_list', arguments: {} },
} satisfies HeadlessProtocol;

const files = { png: { extension: 'png', mime: 'image/png' }, jpeg: { extension: 'jpg', mime: 'image/jpeg' },
  webp: { extension: 'webp', mime: 'image/webp' } } as const;
const photoIds = z.object({ imported: z.array(z.int().positive()) });
const dimensions = z.object({ width: z.int().positive(), height: z.int().positive() });
type Commands = Parameters<Parameters<EngineSession['run']>[0]>[0];

export function createLightcraftEngine(options: EngineOptions, release: CraftRelease) {
  return createDocumentEngine<null, string, LightInspection, LightFormat>({
    options, program: { release, protocol, command: { tool: 'command_run', key: 'id' } }, inspect, edit,
  });
}

async function stagePhoto([source]: readonly ModuleAsset[], session: EngineSession) {
  const entry = Object.values(files).find(file => file.mime === source?.mime);
  if (!source || !entry) throw new Refusal('invalid_input', 'Choose a PNG, JPEG or WebP image from the Library.');
  return { source, path: await session.stage({ source, name: 'source.' + entry.extension }) };
}

async function importPhoto(commands: Commands, path: string) {
  const text = await commands.tool('import', { paths: [path], mode: 'add' }, 'Import the staged photo');
  const [id] = engineJson(text, photoIds).imported;
  if (id === undefined) throw new Refusal('invalid_input', 'LightCraft could not import this photo.');
  return id;
}

async function inspect(work: DocumentWork<string>, session: EngineSession): Promise<LightInspection> {
  const { source, path } = await stagePhoto(work.sources, session);
  return session.run(async commands => {
    const id = await importPhoto(commands, path);
    const text = await commands.command({ command: 'photo.inspect', params: { id } });
    return { assetId: source.assetId, mime: source.mime, ...engineJson(text, dimensions) };
  });
}

async function edit(work: DocumentEdit<null, LightFormat>, session: EngineSession) {
  const { path: source } = await stagePhoto(work.sources, session);
  const { format, operation, steps } = work.plan;
  const file = files[format];
  const path = session.output('result.' + file.extension);
  const texts = await session.run(async commands => {
    const photo = await importPhoto(commands, source);
    const destination = { ids: [photo], path, format, addToPhotos: false };
    const bound = steps.map(step => ({
      command: step.command,
      params: bind(operation, step.params, destination),
    }));
    const texts = await runSteps({ ...work, steps: bound }, commands);
    if (operation !== 'light.export') await commands.command({ command: 'app.export', params: { ...destination, longEdge: 0 } });
    return texts;
  });
  return { files: [{ ...file, path, key: 'photo' }], texts };
}

function bind(operation: string, params: Readonly<Record<string, unknown>>, destination: { ids: number[]; path: string; format: LightFormat; addToPhotos: boolean }) {
  if (operation === 'light.export') return { ...params, ...destination };
  if (operation === 'light.apply') return { ...params, ids: destination.ids };
  return params;
}

import { Refusal, type CraftRelease } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { engineJson, inspectionResult } from '@sanaa/craft/output';
import type { FilmFormat, FilmInput, FilmInspection } from '@sanaa/filmcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type DocumentProgram, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { stageProject } from './projects.js';
import { stageFilmSource } from './sources.js';

type Work = DocumentEdit<FilmInput, FilmFormat>;
type Commands = Parameters<Parameters<EngineSession['run']>[0]>[0];
const protocol: DocumentProgram['protocol'] = {
  label: 'FilmCraft', serverName: 'filmcraft', args: ({ home }) => ['--data-dir', home, 'mcp'],
  catalog: { name: 'command_list', arguments: { enabled_only: false } },
  messages: { timeout: 'FilmCraft took too long.', overflow: 'FilmCraft printed too much output.', refused: 'FilmCraft stopped.' },
};
const imported = z.looseObject({ items: z.array(z.int().positive()), errors: z.array(z.string()), sequences: z.array(z.int().positive()).optional() });
const opened = z.looseObject({ missingMedia: z.int().nonnegative() });
const sequenceInfo = z.looseObject({ duration: z.int().nonnegative() });
// FilmCraft 0.21.1's MCP sequence_inspect documents this timebase for integer timeline durations.
const ticksPerSecond = 254_016_000_000;

export function createFilmcraftEngine(options: EngineOptions & { release: CraftRelease }) {
  return createDocumentEngine<FilmInput, undefined, FilmInspection, FilmFormat>({
    options, program: { release: options.release, protocol, command: { tool: 'command_run', key: 'id' } },
    inspect, edit: render,
  });
}

async function inspect({ sources }: DocumentWork<undefined>, session: EngineSession): Promise<FilmInspection> {
  const source = sources[0];
  if (source?.kind !== 'video') throw new Refusal('invalid_input', 'Choose a Library video.');
  const path = await stageFilmSource({ source, stage: session.stage, basename: 'source' });
  const details = await session.run(async ({ command, redact }) => {
    const text = await command({ command: 'file.mediaPropertiesFile', params: { path } });
    return inspectionResult(redact(text)).text;
  });
  return { assetId: source.assetId, mime: source.mime, details };
}

async function render(work: Work, session: EngineSession) {
  const { plan } = work;
  const { extension } = plan.input;
  const path = session.output('result.' + extension);
  const source = await stageInputs(session, work);
  const texts = await session.run(async commands => {
    await openSequence(commands, source);
    const texts = await runSteps({ ...work, steps: plan.steps }, commands);
    const { assetIds: _assetIds, ...options } = plan.request;
    const params = { hardwareEncoding: 'off', range: plan.operation === 'film.trim' ? 'custom' : 'entire', ...options,
      path, format: plan.format, wait: true };
    await checkRange(commands, params);
    await commands.command({ command: 'file.exportMedia', params });
    return texts;
  });
  const mime = extension === 'mp4' ? 'video/mp4' : 'video/quicktime';
  return { files: [{ path, mime, extension, key: 'video' }], texts: plan.steps.length ? texts : undefined } as const;
}

type Inputs = { paths: string[]; mode: 'clips' | 'otio' | 'native' };
async function stageInputs(session: EngineSession, { plan, sources, readLinked }: Work): Promise<Inputs> {
  if (plan.input.kind === 'project') {
    const project = await stageProject({ session, source: sources[0], read: readLinked });
    return { paths: [project.path], mode: project.native ? 'native' : 'otio' };
  }
  const paths = [];
  for (const [index, source] of sources.entries()) {
    if (source.kind !== 'video') throw new Refusal('invalid_input', 'Choose Library videos.');
    paths.push(await stageFilmSource({ source, stage: session.stage, basename: 'source-' + (index + 1) }));
  }
  return { paths, mode: 'clips' };
}

async function openSequence({ command }: Commands, { paths, mode }: Inputs) {
  if (mode === 'native') {
    const { missingMedia } = engineJson(await command({ command: 'file.open', params: { path: paths[0] } }), opened);
    if (missingMedia) throw new Refusal('invalid_input', 'The FilmCraft project refers to media outside staging. Use Library-linked OpenTimelineIO for external clips.');
    return;
  }
  const result = engineJson(await command({ command: 'file.import', params: { paths } }), imported);
  if (result.errors.length) throw new Refusal('invalid_input', result.errors.join(' ').slice(0, 600));
  if (mode === 'otio') {
    const sequence = result.sequences?.[0];
    if (sequence === undefined) throw new Refusal('invalid_input', 'FilmCraft found no sequence in this project.');
    await command({ command: 'sequence.open', params: { item: sequence } });
    return;
  }
  if (result.items.length !== paths.length) throw new Refusal('invalid_input', 'FilmCraft could not import every selected video.');
  await command({ command: 'file.newSequenceFromClip', params: { items: result.items } });
}

async function checkRange({ command }: Commands, params: Record<string, unknown>) {
  if (params.range !== 'custom') return;
  if (typeof params.sequence === 'number') await command({ command: 'sequence.open', params: { item: params.sequence } });
  const { duration } = engineJson(await command({ command: 'sequence.inspect', params: {} }), sequenceInfo);
  if (typeof params.endSeconds === 'number' && params.endSeconds > duration / ticksPerSecond) {
    throw new Refusal('invalid_input', 'The end must be within the sequence duration.');
  }
}

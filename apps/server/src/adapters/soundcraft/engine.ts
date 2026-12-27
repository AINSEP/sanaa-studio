import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { Refusal, type CraftRelease, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { engineJson } from '@sanaa/craft/output';
import type { SoundEdit, SoundFormat, SoundInspect } from '@sanaa/soundcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { pinnedProtocol } from '../craft/pinned.js';
import type { extractAudio } from '../media/extract-audio.js';
import { monoBounce } from './mono.js';

type Extract = ReturnType<typeof extractAudio>;
type Options = EngineOptions & { release: CraftRelease; extract: Extract };
const extensions: Partial<Record<ModuleAsset['mime'], string>> = {
  'audio/wav': 'wav', 'audio/aiff': 'aiff', 'audio/flac': 'flac', 'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg',
};
const importedTrack = z.object({ imported: z.tuple([z.object({ track: z.number().int().nonnegative() })]) });
const clipRange = z.object({ start: z.number().int(), end: z.number().int() });
const outputMime = { wav: 'audio/wav', aiff: 'audio/aiff', flac: 'audio/flac' } as const;

export function createSoundcraftEngine(options: Options) {
  const { release, extract } = options;
  const protocol = pinnedProtocol({ release, label: 'SoundCraft' });
  return createDocumentEngine<SoundEdit, SoundInspect, string, SoundFormat>({
    options,
    program: { release, protocol: {
      ...protocol,
      args: ({ input, output }) => ['mcp', '--automation-read-root', input, '--automation-write-root', output],
      catalog: { name: 'list_commands', arguments: {} },
    }, command: { tool: 'execute', key: 'command' } },
    edit: (work, session) => editAudio(work, session, extract),
    inspect: (work, session) => inspectAudio(work, session, extract),
  });
}

async function stageAudio(work: Pick<DocumentWork<unknown>, 'sources' | 'signal'>, session: EngineSession, extract: Extract) {
  const [source] = work.sources;
  if (!source) throw new Refusal('invalid_input', 'Choose Library audio or video.');
  if (source.kind === 'video') return stageVideo({ source, session, signal: work.signal }, extract);
  const extension = extensions[source.mime];
  if (!extension) throw new Refusal('invalid_input', 'Choose Library audio or video in a supported format.');
  return session.stage({ source, name: 'source.' + extension });
}

async function stageVideo({ source, session, signal }: { source: ModuleAsset; session: EngineSession; signal: AbortSignal }, extract: Extract) {
  const stagedVideo: string[] = [];
  const stage: EngineSession['stage'] = async input => {
    const path = await session.stage(input);
    stagedVideo.push(path);
    return path;
  };
  const audio = await extract({ source, session: { ...session, stage }, signal });
  await Promise.all(stagedVideo.map(path => rm(path, { force: true })));
  return audio;
}

async function inspectAudio(work: DocumentWork<SoundInspect>, session: EngineSession, extract: Extract) {
  const path = await stageAudio(work, session, extract);
  return session.run(async commands => {
    await commands.command({ command: 'file.import_audio', params: { path } }, 'Import the audio');
    const text = await commands.command({ command: 'session.inspect', params: { detail: work.input.detail ?? 'full' } }, 'Inspect the session');
    return commands.redact(text);
  });
}

async function editAudio(work: DocumentEdit<SoundEdit, SoundFormat>, session: EngineSession, extract: Extract) {
  const path = await stageAudio(work, session, extract);
  const { format, operation, input, steps } = work.plan;
  const target = session.output(randomUUID() + '.' + format);
  const texts = await session.run(async commands => {
    const imported = await commands.command({ command: 'file.import_audio', params: { path } }, 'Import the audio');
    const { imported: [{ track }] } = engineJson(commands.redact(imported), importedTrack);
    await commands.command({ command: 'edit.select', params: { tracks: [track] } }, 'Select the imported track');
    const results = await runSteps({ ...work, steps }, commands);
    const range = operation === 'sound.trim' ? engineJson(results[0] ?? '', clipRange) : input.exportParams;
    const params = await monoBounce({ commands, params: { ...range, path: target, format } });
    await commands.command({ command: 'file.bounce_mix', params }, 'Bounce the mix');
    return results;
  });
  return { files: [{ path: target, mime: outputMime[format], extension: format, key: 'mix' }], texts };
}

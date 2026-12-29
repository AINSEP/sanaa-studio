import { readFile, stat } from 'node:fs/promises';
import { exportCommands, type AnimationFormat, type AnimationInput, type AnimationInspection } from '@sanaa/anicraft/contracts';
import { Refusal, type Asset, type CraftRelease, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { newDocument } from '@sanaa/craft/new-document';
import { engineJson, inspectionResult } from '@sanaa/craft/output';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type DocumentProgram, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { fileLimit, uploadByteLimit } from '../media/inspect.js';
import { videoHelper, videoJob, type VideoHost } from './video.js';

const protocol: DocumentProgram['protocol'] = {
  label: 'AniCraft', serverName: 'anicraft',
  args: ({ input, output }) => ['mcp', '--automation-read-root', input, '--automation-write-root', output],
  catalog: { name: 'anicraft_commands', arguments: {} },
  messages: { timeout: 'AniCraft took too long.', overflow: 'AniCraft printed too much output.', refused: 'AniCraft stopped.' },
};
const mimes: Record<AnimationFormat, Asset['mime']> = {
  png: 'image/png', gif: 'image/gif', apng: 'image/png', webp: 'image/webp', webm: 'video/webm', anicraft: 'application/x-craft-project',
};
const document = z.looseObject({ format: z.literal('anicraft'), version: z.number().int().min(1).max(4), document: z.record(z.string(), z.unknown()) });

export function createAnicraftEngine(options: EngineOptions & { release: CraftRelease; ffmpeg?: VideoHost['ffmpeg'] }) {
  const host: VideoHost = { platform: options.platform ?? process.platform, ffmpeg: options.ffmpeg };
  return createDocumentEngine<AnimationInput, undefined, AnimationInspection, AnimationFormat>({
    options, program: { release: options.release, protocol, command: { tool: 'anicraft_run', key: 'command' } },
    inspect, edit: (work, session) => animate(work, session, host),
  });
}

async function inspect({ sources }: DocumentWork<undefined>, session: EngineSession): Promise<AnimationInspection> {
  const source = requireAnimation(sources[0]);
  const path = await stageAnimation(session, source);
  const details = await session.run(async ({ command, redact }) => {
    await command({ command: 'file.open', params: { path } });
    const text = await command({ command: 'doc.info', params: {} });
    return inspectionResult(redact(text)).text;
  });
  return { assetId: source.assetId, mime: source.mime, details };
}

function requireAnimation(source: ModuleAsset | undefined) {
  if (source?.mime !== 'application/x-craft-project') throw new Refusal('invalid_input', 'Choose an AniCraft document from the Library.');
  return source;
}

function stageAnimation(session: EngineSession, source: ModuleAsset) {
  return session.stage({ source, name: 'source.anicraft', native: 'anicraft' });
}

type Work = DocumentEdit<AnimationInput, AnimationFormat>;

/** How the job gets its document: file.new for a new one, or the staged Library file. */
async function starting({ plan, sources }: Work, session: EngineSession) {
  if (plan.input.kind === 'new') {
    const { step, name, named } = newDocument(plan, 'anicraft', 'Animation');
    // A new document's request holds file.new's settings, not the save command's.
    return { step, request: {}, naming: { name, named } };
  }
  const path = await stageAnimation(session, requireAnimation(sources[0]));
  return { step: { command: 'file.open', params: { path } }, request: plan.request, naming: {} };
}

async function animate(work: Work, session: EngineSession, host: VideoHost) {
  const { plan, sources } = work;
  const { extension } = plan.input;
  const { step, request, naming } = await starting(work, session);
  const video = await videoJob({ steps: plan.steps, source: sources[1], signal: work.signal }, session, host);
  const helper = plan.format === 'webm' ? await videoHelper(exportCommands.webm, host, work.signal) : video.helper;
  const path = session.output('result.' + extension);
  const texts = await session.run(async commands => {
    await commands.command(step);
    const results = await runSteps({ ...work, steps: video.steps }, commands);
    const finish = plan.format === 'anicraft' ? 'file.save_as' : exportCommands[plan.format];
    await commands.command({ command: finish, params: { ...request, path } });
    return results;
  }, helper);
  const file = { path, mime: mimes[plan.format], native: plan.format === 'anicraft' ? 'anicraft' : undefined, extension, key: 'animation', ...naming };
  if (file.native) {
    await session.validate(file);
    await validateDocument(path);
  }
  return { files: [file], texts: plan.steps.length ? texts : undefined };
}

async function validateDocument(path: string) {
  const limit = uploadByteLimit('application/json');
  if ((await stat(path)).size > limit) throw fileLimit(limit);
  try { engineJson(await readFile(path, 'utf8'), document); }
  catch { throw new Refusal('invalid_input', 'AniCraft did not write a valid project document.'); }
}

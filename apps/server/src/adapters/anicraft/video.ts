import { videoImportCommands } from '@sanaa/anicraft/contracts';
import { Refusal, type ModuleAsset } from '@sanaa/contracts';
import type { CraftStep } from '@sanaa/craft/ports';
import type { EngineSession } from '../craft/document.js';
import type { JobHelper } from '../craft/headless.js';

/** What a video job needs from the computer: its platform, and Studio's own installed and hash-checked FFmpeg. */
export type VideoHost = { platform: NodeJS.Platform; ffmpeg?: (signal: AbortSignal) => Promise<string | undefined> };

type VideoInput = { steps: readonly CraftStep[]; source?: ModuleAsset; signal: AbortSignal };
type VideoJob = { steps: readonly CraftStep[]; helper?: JobHelper };

const extensions: Partial<Record<ModuleAsset['mime'], string>> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

/**
 * A job that imports a video gets a read-only copy of it and may start FFmpeg; its video steps are pointed at that copy.
 * Every other job comes back unchanged, with no program besides the engine.
 */
export async function videoJob({ steps, source, signal }: VideoInput, session: Pick<EngineSession, 'stage'>, host: VideoHost): Promise<VideoJob> {
  const first = steps.find(isVideoStep);
  if (!first) return { steps };
  const program = await videoProgram(first.command, host, signal);
  const path = await stageVideo(session, source);
  return {
    steps: steps.map(step => isVideoStep(step) ? { command: step.command, params: { ...step.params, path } } : step),
    helper: { program, variable: 'ANICRAFT_FFMPEG' },
  };
}

function isVideoStep(step: CraftStep) {
  return videoImportCommands.includes(step.command);
}

async function videoProgram(command: string, { platform, ffmpeg }: VideoHost, signal: AbortSignal) {
  if (platform !== 'darwin') {
    throw new Refusal('unavailable', command + ' cannot run on this computer yet: AniCraft may only start Studio’s FFmpeg on macOS.');
  }
  const program = await ffmpeg?.(signal);
  if (!program) {
    throw new Refusal('unavailable', command + ' needs FFmpeg, which is not installed. It is an extra download in Studio: '
      + 'install it with media.ffmpeg.install, then run this again.');
  }
  return program;
}

function stageVideo(session: Pick<EngineSession, 'stage'>, source: ModuleAsset | undefined) {
  const extension = source && extensions[source.mime];
  if (!source || !extension) throw new Refusal('invalid_input', 'videoAssetId must be an MP4, MOV or WebM video in the Library.');
  return session.stage({ source, name: 'video.' + extension });
}

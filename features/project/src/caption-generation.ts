import {
  captionTextLimit, Refusal, type CaptionCue, type CaptionGenerationInput, type CaptionGenerationStatus, type Project,
} from '@sanaa/contracts';
import { buildCaptionCues, captionBytes, captionOverflow, captionText, type CaptionWords } from './caption-cues.js';
import { captionPieces } from './caption-pieces.js';
import { projectChanged } from './history.js';
import type { CaptionAudioFile, CaptionGeneration, CaptionJobWork, CaptionService } from './ports.js';
import { captionAudioPlan } from './render/sequence.js';

type Source = {
  get(input: { id: string }): Promise<Project>;
  hasCaptions(project: Project): boolean;
  save: CaptionService['update'];
  exportable(cues: CaptionCue[]): boolean;
};

export function createCaptionGeneration(generation: CaptionGeneration | undefined, source: Source) {
  return {
    generationStatus: () => generation?.status() ?? Promise.resolve({ available: false, reason: 'unavailable' } as const),
    async generate(input: CaptionGenerationInput, signal: AbortSignal = new AbortController().signal): ReturnType<CaptionGeneration['start']> {
      if (!generation) throw speechUnavailable();
      const { id, revision, jobId, replace } = input;
      return generation.start({ id: jobId, request: { operation: 'generate_captions', projectId: id, revision, replace },
        async prepare() {
          const project = await source.get(input);
          if (project.revision !== revision) throw projectChanged();
          if (replace !== true && source.hasCaptions(project)) {
            throw new Refusal('conflict', 'This project already has captions. Confirm replacement to write new captions.');
          }
          const plan = captionAudioPlan(project.document);
          assertSpeech(await generation.status());
          const prepared = await generation.prepareAudio(plan, signal);
          signal.throwIfAborted();
          return async (work, { committing }) => {
            const { cues, failedPieces } = await prepared.mix(work, audio => recognize({ generation, audio, work, exportable: source.exportable }));
            work.signal.throwIfAborted();
            committing();
            const save = async () => ({ captions: { cues, failedPieces, savedRevision: await saveCaptions(source.save, input, cues) } });
            if (!work.stage) return save();
            work.stage(save);
            // Replaced by what `save` gives.
            return { captions: { cues, failedPieces, savedRevision: null } };
          };
        },
      });
    },
  };
}

function assertSpeech(status: CaptionGenerationStatus) {
  if (status.available) return;
  if (status.reason === 'permission') throw new Refusal('unavailable', 'Allow Speech Recognition in macOS System Settings to write captions.');
  throw speechUnavailable();
}

function speechUnavailable() {
  return new Refusal('unavailable', 'On-device speech recognition is unavailable.');
}

async function recognize({ generation, audio, work, exportable }: {
  generation: CaptionGeneration; audio: CaptionAudioFile; work: CaptionJobWork; exportable: Source['exportable'];
}) {
  const { signal, progress } = work;
  const { values, durationMs } = await audio.levels(signal);
  const pieces = captionPieces(values, durationMs);
  const words: CaptionWords[] = [];
  let failedPieces = 0;
  let lastFailure: unknown;
  let bytes = 0;
  for (const [index, piece] of pieces.entries()) {
    signal.throwIfAborted();
    const pcm = await audio.pcm({ startMs: Math.max(0, piece.startMs - 150), endMs: Math.min(durationMs, piece.endMs + 150) });
    signal.throwIfAborted();
    const text = await generation.transcribe(pcm, signal).then(captionText, (error: unknown) => {
      failedPieces++;
      lastFailure = error;
      return '';
    });
    signal.throwIfAborted();
    if (text) {
      bytes += captionBytes(text);
      if (bytes > captionTextLimit) throw captionOverflow();
      words.push({ ...piece, text });
    }
    progress(0.25 + 0.74 * (index + 1) / pieces.length);
  }
  if (failedPieces && failedPieces === pieces.length) throw lastFailure;
  if (!words.length) throw new Refusal('invalid_input', 'No speech could be recognized in the project audio.');
  return { cues: buildCaptionCues(words, exportable), failedPieces };
}

async function saveCaptions(save: CaptionService['update'], input: CaptionGenerationInput, cues: CaptionCue[]) {
  try {
    return (await save({ id: input.id, revision: input.revision, cues })).revision;
  } catch (error) {
    // Transcription succeeded. A newer revision still needs the owner's choice of when to apply it.
    if (error instanceof Refusal && (error.code === 'conflict' || error.code === 'not_found')) return null;
    throw error;
  }
}

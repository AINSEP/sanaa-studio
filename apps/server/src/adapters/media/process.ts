import { runProgram } from '../process.js';

export type RunProcess = typeof runProcess;

/** Buffered FFmpeg output is probe or filter metadata; streamed output is `-progress` lines for a whole render. */
const bufferedBytes = 262_144;
const streamedBytes = 16 * 1024 * 1024;

/** Run FFmpeg or ffprobe through the shared program runner, with FFmpeg's owner-facing messages. */
export function runProcess(required: { command: string; cwd?: string; args: string[]; signal: AbortSignal; timeout: number }, options: { output?(chunk: string): void } = {}) {
  return runProgram({
    ...required, label: 'FFmpeg', output: options.output, maxStdout: options.output ? streamedBytes : bufferedBytes,
    messages: {
      timeout: 'FFmpeg timed out. Try a shorter clip.',
      overflow: 'The media probe produced too much metadata.',
      refused: 'FFmpeg could not process this clip. Check its format and encoder support.',
    },
  });
}

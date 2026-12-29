import { runProgram, type ProgramRequest } from '../process.js';

export type RunProcess = typeof runProcess;

/** Buffered FFmpeg output is probe or filter metadata; streamed output is `-progress` lines for a whole render. */
const bufferedBytes = 262_144;
const streamedBytes = 16 * 1024 * 1024;

type Request = { openh264Library?: string; command: string; cwd?: string; args: string[]; signal: AbortSignal; timeout: number };
type Options = { output?(chunk: string): void };

/** Run FFmpeg or ffprobe through the shared program runner, with FFmpeg's owner-facing messages. */
export function runProcess(required: Request, options?: Options): Promise<string> {
  return runProgram(ffmpegRequest(required, options));
}

export function ffmpegRequest(required: Request, options: Options = {}): ProgramRequest {
  return {
    ...required, env: required.openh264Library ? { SANAA_OPENH264_LIBRARY: required.openh264Library } : undefined, label: 'FFmpeg', output: options.output, maxStdout: options.output ? streamedBytes : bufferedBytes,
    messages: {
      timeout: 'FFmpeg timed out. Try a shorter clip.',
      overflow: 'The media probe produced too much metadata.',
      refused: 'FFmpeg could not process this clip. Check its format and encoder support.',
    },
  };
}

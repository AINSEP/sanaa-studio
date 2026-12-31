import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createNativeMacTranscriptionPort } from '@jini-ai/voice/macos';
import { buildWavHeader } from '@jini-ai/voice/macos/desktop';
import { captionPcmRate, Refusal, type CaptionGenerationStatus } from '@sanaa/contracts';

const exec = promisify(execFile);
const permissionMessage = 'Allow Speech Recognition in macOS System Settings to write captions.';
const timeoutMessage = 'On-device speech recognition timed out on a piece of audio.';
const failedMessage = 'On-device speech recognition could not transcribe a piece of audio.';
const compiler = '/usr/bin/swiftc';
const notAuthorized = 'speech-recognition-not-authorized:';
/** macOS has not asked the person yet. Only a transcription asks, so this counts as available. */
const notAsked = notAuthorized + 'not-determined';
const helperMs = 10_000;
export const maxRecordingSeconds = 120;
/**
 * The helper gives itself 30 seconds plus the length of the recording and then returns the words it has. Killing it
 * sooner loses them, so this waits that long and 20 seconds more for it to start.
 */
const transcribeMs = (30 + maxRecordingSeconds + 20) * 1000;
/** The helper waits 15 seconds for the person's answer before it starts on the audio. */
const askingMs = 15_000 + transcribeMs;
/** That long in mono PCM16 at 96 kHz, the highest rate taken, with its header. */
export const maxRecordingBytes = 24 * 1024 * 1024;
export type VoicePort = { isAvailable(): Promise<{ available: boolean; reason?: string }>; transcribe(input: { wavBuffer: Uint8Array }): Promise<{ text: string }> };

export function localSpeech(root: string, sourcePath?: string) {
  if (process.platform !== 'darwin' || !sourcePath) return undefined;
  const directory = join(root, 'voice-cache');
  const failed = () => 'On-device speech recognition is unavailable.';
  let asks = false;
  return createNativeMacTranscriptionPort({
    binaryPath: join(directory, 'jini-0.7.11-speech'), tempFilePrefix: 'sanaa-voice-',
    messages: { compilerMissing: failed(), compilerFailed: failed, invalidOutput: failed, cannotTranscribe: failed, recognitionFailed: recognitionMessage },
  }, {
    sourcePath, compilerPath: compiler,
    tempFilePath: () => join(root, 'work', 'voice-' + randomUUID() + '.wav'),
    execFileAsync: async ({ file, args }) => {
      const run = (timeout: number) => exec(file, args, { timeout, maxBuffer: 65_536, env: { PATH: '/usr/bin:/bin' } });
      if (file === compiler) return run(30_000);
      const speaking = asks ? askingMs : transcribeMs;
      const result = await run(args[0] === 'check' ? helperMs : speaking);
      // `check` never asks: it says whether the next transcription will.
      asks = args[0] === 'check' && result.stdout.includes(notAsked);
      return result;
    },
  });
}

export function createVoice(port?: VoicePort) {
  let dictation: Promise<{ text: string }> | undefined;
  let caption: Promise<{ text: string }> | undefined;
  async function record(read: () => Promise<Buffer>) {
    await caption?.catch(() => undefined);
    if (!port || !(await availability(port)).available) throw unavailable();
    const wav = validateWav(await read());
    return recognize(port, wav).catch(() => { throw unavailable(); });
  }
  return {
    async status() { return { available: (await availability(port)).available }; },
    captionStatus: () => availability(port),
    async transcribe(read: () => Promise<Buffer>) {
      // Recordings are transcribed one at a time, and the next one waits.
      while (dictation) await dictation.catch(() => undefined);
      const mine = dictation = record(read);
      try { return await mine; }
      finally { dictation = undefined; }
    },
    async transcribeCaption(pcm: Uint8Array, signal: AbortSignal) {
      // Reserve the next opening for dictation while a caption piece is in flight.
      while (dictation || caption) {
        signal.throwIfAborted();
        await (dictation ?? caption)?.catch(() => undefined);
      }
      signal.throwIfAborted();
      if (!port) throw unavailable();
      const header = buildWavHeader({ sampleRate: captionPcmRate, sampleCount: pcm.byteLength / 2 });
      caption = recognize(port, validateWav(Buffer.concat([header, pcm]))).catch(error => { throw captionFailure(error); });
      try { return (await caption).text; }
      finally { caption = undefined; }
    },
  };
}

async function recognize(port: VoicePort, wavBuffer: Buffer) {
  const result = await port.transcribe({ wavBuffer });
  if (!result || typeof result.text !== 'string') throw unavailable();
  return { text: result.text };
}

function recognitionMessage({ reason }: { reason: string }) {
  if (reason.startsWith(notAuthorized)) return permissionMessage;
  if (reason.startsWith('timed-out-after-')) return timeoutMessage;
  return failedMessage;
}

function captionFailure(error: unknown) {
  if (error instanceof Error && [permissionMessage, timeoutMessage, failedMessage].includes(error.message)) {
    return new Refusal('unavailable', error.message);
  }
  // execFile terminates a helper that exceeds the same deadline used by dictation.
  const timedOut = error instanceof Error && 'killed' in error && error.killed === true;
  return new Refusal('unavailable', timedOut ? timeoutMessage : failedMessage);
}

function unavailable() { return new Refusal('unavailable', 'On-device speech recognition is unavailable.'); }

async function availability(port?: VoicePort): Promise<CaptionGenerationStatus> {
  const status = await Promise.resolve().then(() => port?.isAvailable()).catch(() => undefined);
  if (status?.available === true || status?.reason === notAsked) return { available: true };
  const reason = status?.reason?.startsWith(notAuthorized) ? 'permission' : 'unavailable';
  return { available: false, reason };
}

export function validateWav(bytes: Buffer) {
  if (bytes.length < 46 || bytes.length > maxRecordingBytes || !isWave(bytes)) throw invalidWave();
  const chunks = waveChunks(bytes);
  const format = chunks.get('fmt ');
  const audio = chunks.get('data');
  if (!format || !audio || !isPcmFormat(format)) throw invalidWave();
  const rate = format.readUInt32LE(4);
  if (!audio.length || audio.length % 2 || audio.length > 2 * maxRecordingSeconds * rate) throw invalidWave();
  return bytes;
}

function isWave(bytes: Buffer) {
  return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.readUInt32LE(4) === bytes.length - 8 &&
    bytes.toString('ascii', 8, 12) === 'WAVE';
}

function waveChunks(bytes: Buffer) {
  const chunks = new Map<string, Buffer>();
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) throw invalidWave();
    const kind = bytes.toString('ascii', offset, offset + 4);
    const start = offset + 8;
    const end = start + bytes.readUInt32LE(offset + 4);
    offset = end + (end % 2);
    if (offset > bytes.length) throw invalidWave();
    if (kind !== 'fmt ' && kind !== 'data') continue;
    if (chunks.has(kind)) throw invalidWave();
    chunks.set(kind, bytes.subarray(start, end));
  }
  return chunks;
}

function isPcmFormat(format: Buffer) {
  if (format.length < 16) return false;
  const rate = format.readUInt32LE(4);
  return rate >= 8000 && rate <= 96000 && format.readUInt16LE(0) === 1 &&
    format.readUInt16LE(2) === 1 && format.readUInt32LE(8) === rate * 2 &&
    format.readUInt16LE(12) === 2 && format.readUInt16LE(14) === 16;
}
function invalidWave() { return new Refusal('invalid_input', 'Send a mono PCM WAV recording no longer than 2 minutes.'); }

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createNativeMacTranscriptionPort } from '@jini-ai/voice/macos';
import { Refusal } from '@sanaa/contracts';

const exec = promisify(execFile);
const compiler = '/usr/bin/swiftc';
export const maxRecordingBytes = 2 * 1024 * 1024;
export type VoicePort = { isAvailable(): Promise<{ available: boolean }>; transcribe(input: { wavBuffer: Uint8Array }): Promise<{ text: string }> };

export function localSpeech(root: string, sourcePath?: string) {
  if (process.platform !== 'darwin' || !sourcePath) return undefined;
  const directory = join(root, 'voice-cache');
  const failed = () => 'On-device speech recognition is unavailable.';
  return createNativeMacTranscriptionPort({
    binaryPath: join(directory, 'jini-0.7.11-speech'), tempFilePrefix: 'sanaa-voice-',
    messages: { compilerMissing: failed(), compilerFailed: failed, invalidOutput: failed, cannotTranscribe: failed, recognitionFailed: failed },
  }, {
    sourcePath, compilerPath: compiler,
    tempFilePath: () => join(directory, randomUUID() + '.wav'),
    execFileAsync: async ({ file, args }) => exec(file, args, {
      timeout: file === compiler ? 30_000 : 10_000, maxBuffer: 65_536, env: { PATH: '/usr/bin:/bin' },
    }),
  });
}

export function createVoice(port?: VoicePort) {
  let busy = false;
  return {
    async status() { return { available: await probe(port) }; },
    async transcribe(read: () => Promise<Buffer>) {
      if (busy) throw new Refusal('busy', 'Another voice recording is being transcribed.');
      busy = true;
      try {
        if (!port || !await probe(port)) throw unavailable();
        const wavBuffer = validateWav(await read());
        const result = await port.transcribe({ wavBuffer }).catch(() => { throw unavailable(); });
        if (!result || typeof result.text !== 'string') throw unavailable();
        return { text: result.text };
      } finally { busy = false; }
    },
  };
}

function unavailable() { return new Refusal('unavailable', 'On-device speech recognition is unavailable.'); }
async function probe(port?: VoicePort) {
  try { return (await port?.isAvailable())?.available === true; }
  catch { return false; }
}

export function validateWav(bytes: Buffer) {
  if (bytes.length < 46 || bytes.length > maxRecordingBytes || !isWave(bytes)) throw invalidWave();
  const chunks = waveChunks(bytes);
  const format = chunks.get('fmt ');
  const audio = chunks.get('data');
  if (!format || !audio || !isPcmFormat(format)) throw invalidWave();
  const rate = format.readUInt32LE(4);
  if (!audio.length || audio.length % 2 || audio.length > 24 * rate) throw invalidWave();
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
function invalidWave() { return new Refusal('invalid_input', 'Send a mono PCM WAV recording no longer than 12 seconds.'); }

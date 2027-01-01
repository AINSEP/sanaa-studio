import type { FileHandle } from 'node:fs/promises';
import { captionPcmRate, Refusal } from '@sanaa/contracts';
import { captionWindowMs, type CaptionAudioFile } from '@sanaa/project';
import { openMediaFile } from './inspect.js';

const bytesPerMs = captionPcmRate * 2 / 1000;
const windowBytes = captionWindowMs * bytesPerMs;
const blockBytes = windowBytes * 100;

export async function readCaptionWave<T>(path: string, withAudio: (audio: CaptionAudioFile) => Promise<T>) {
  const file = await openMediaFile(path);
  try {
    const data = await pcmChunk(file);
    return await withAudio({
      levels: signal => loudness(file, data, signal),
      async pcm({ startMs, endMs }) {
        const start = startMs * bytesPerMs;
        const end = endMs * bytesPerMs;
        const pcm = Buffer.alloc(end - start);
        await readAt(file, pcm, data.offset + start);
        return pcm;
      },
    });
  } finally { await file.close(); }
}

async function pcmChunk(file: FileHandle) {
  const { size } = await file.stat();
  const header = Buffer.alloc(12);
  await readAt(file, header, 0);
  if (!isRiffWave(header, size)) throw invalidWave();
  return findPcm(file, size);
}

function isRiffWave(header: Buffer, size: number) {
  return header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8) === 'WAVE' &&
    header.readUInt32LE(4) + 8 === size;
}

async function findPcm(file: FileHandle, size: number) {
  const chunk = Buffer.alloc(8);
  let validFormat = false;
  for (let position = 12; position + chunk.length <= size;) {
    await readAt(file, chunk, position);
    const bytes = chunk.readUInt32LE(4);
    const offset = position + chunk.length;
    if (offset + bytes > size) throw invalidWave();
    const kind = chunk.toString('ascii', 0, 4);
    if (kind === 'fmt ') validFormat = bytes >= 16 && await monoPcm(file, offset);
    if (kind === 'data' && validFormat && bytes > 0 && bytes % 2 === 0) return { offset, bytes };
    position = offset + bytes + bytes % 2;
  }
  throw invalidWave();
}

async function monoPcm(file: FileHandle, offset: number) {
  const format = Buffer.alloc(16);
  await readAt(file, format, offset);
  return format.readUInt16LE(0) === 1 && format.readUInt16LE(2) === 1 &&
    format.readUInt32LE(4) === captionPcmRate && format.readUInt16LE(14) === 16;
}

async function loudness(file: FileHandle, data: { offset: number; bytes: number }, signal: AbortSignal) {
  const values = new Float32Array(Math.ceil(data.bytes / windowBytes));
  const block = Buffer.alloc(blockBytes);
  for (let offset = 0; offset < data.bytes; offset += block.length) {
    signal.throwIfAborted();
    const read = block.subarray(0, Math.min(block.length, data.bytes - offset));
    await readAt(file, read, data.offset + offset);
    for (let index = 0; index < read.length; index += windowBytes) {
      values[(offset + index) / windowBytes] = rms(read.subarray(index, index + windowBytes));
    }
  }
  return { values, durationMs: Math.floor(data.bytes / bytesPerMs) };
}

function rms(bytes: Buffer) {
  let squares = 0;
  for (let at = 0; at < bytes.length; at += 2) squares += bytes.readInt16LE(at) ** 2;
  return Math.sqrt(squares / (bytes.length / 2)) / 32768;
}

async function readAt(file: FileHandle, buffer: Buffer, position: number) {
  for (let offset = 0; offset < buffer.length;) {
    const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, position + offset);
    if (!bytesRead) throw invalidWave();
    offset += bytesRead;
  }
}

function invalidWave() {
  return new Refusal('unavailable', 'FFmpeg did not produce readable audio for captions.');
}

import { readFile, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { Refusal } from '@sanaa/contracts';
import type { AnyEngineStep, PhotoEngine } from '../src/ports.js';

export { photocraftModule } from '../index.js';

/** Tiny valid 1 × 1 images for formats the fake cannot encode itself. */
const fixed = {
  jpeg: '/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AAA//2Q==',
  webp: 'UklGRiQAAABXRUJQVlA4IBgAAABQAQCdASoBAAEAAsBMJaQABHQAAORAAAA=',
} as const;

/** A solid grey RGB PNG of the given size, built with Node's zlib only. */
export function pngBytes(width: number, height: number) {
  const row = Buffer.alloc(1 + width * 3, 128);
  row[0] = 0;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, check]);
}

/** The width and height in a PNG header, or `undefined` for other bytes. */
export function pngSize(bytes: Buffer) {
  if (bytes.length < 24 || bytes.toString('latin1', 12, 16) !== 'IHDR') return undefined;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** `rotated` makes `inspect` report the source turned 90°, as an engine does for a photo with an EXIF orientation. */
/**
 * `version` is the engine version `status` reports, which picks the catalog listed. `unknown` names command IDs the
 * fake engine refuses as PhotoCraft refuses an ID it does not know; `text` is each step's text result.
 */
type Options = {
  ready?: boolean; installed?: boolean; rotated?: boolean; failure?: 'refusal' | 'crash'; hold?: boolean; version?: string;
  unknown?: readonly string[]; text?(step: AnyEngineStep): string;
};
export type FakeRun = { source: string; output: string; steps: readonly AnyEngineStep[]; format: string; mode: 'typed' | 'catalog' };

/**
 * A PhotoCraft stand-in that writes a real image file. PNG output has the size the steps produce; JPEG and WebP output
 * is a fixed 1 × 1 image. `hold` keeps each run waiting until `release()` or its signal aborts, for cancellation tests.
 */
export function fakePhotoEngine(options: Options = {}) {
  const runs: FakeRun[] = [];
  const waiting = new Set<() => void>();
  const engine: PhotoEngine = {
    presence: () => options.installed === false ? { ok: false, message: 'PhotoCraft is not installed on this computer.' } : { ok: true },
    status: async () => options.ready === false ? { ready: false, message: 'PhotoCraft is not set up on this computer.' }
      : { ready: true, engine: { id: 'photocraft-fake', version: options.version ?? '0.0.0-test' } },
    run: request => write({ ...request, mode: 'typed' }),
    runAny: async request => {
      const size = await write({ ...request, mode: 'catalog' });
      return { ...size, output: request.steps.map(step => options.text?.(step) ?? JSON.stringify({ ran: step.command })) };
    },
    files: { read: path => readFile(path), write: (path, bytes) => writeFile(path, bytes) },
    document: async ({ bytes, steps }) => ({
      bytes: Buffer.concat([bytes, Buffer.from(steps.map(step => '+' + step.command).join(''))]),
      preview: pngBytes(2, 2), width: 2, height: 2,
      layers: [{ id: 1, name: 'Background', kind: 'Pixel', visible: true, opacity: 1, selected: true }],
    }),
    async inspect(request) {
      const size = await sourceSize(request.source.path);
      return options.rotated ? { width: size.height, height: size.width } : size;
    },
  };
  /** Record the run, report halfway progress, then write the output or fail as `options` asks. */
  async function write(request: Parameters<PhotoEngine['runAny']>[0] & { mode: FakeRun['mode'] }) {
    runs.push({ source: request.source.path, output: request.output, steps: request.steps, format: request.format, mode: request.mode });
    request.progress(0.5);
    if (options.hold) await held(request.signal, waiting);
    request.signal.throwIfAborted();
    if (options.failure === 'refusal') throw new Refusal('invalid_input', 'PhotoCraft could not read this image.');
    if (options.failure === 'crash') throw new Error('fake engine crashed');
    const unknown = request.steps.findIndex(step => options.unknown?.includes(step.command));
    if (unknown >= 0) {
      const id = request.steps[unknown]!.command;
      throw new Refusal('invalid_input', 'Step ' + (unknown + 1) + ' (' + id + '): unknown command `' + id + '`');
    }
    const size = resized(await sourceSize(request.source.path), request.steps);
    await writeFile(request.output, request.format === 'png' ? pngBytes(size.width, size.height) : Buffer.from(fixed[request.format], 'base64'));
    return request.format === 'png' ? size : { width: 1, height: 1 };
  }
  return { engine, runs, release() { for (const resume of waiting) resume(); waiting.clear(); }, pending: () => waiting.size };
}

function held(signal: AbortSignal, waiting: Set<() => void>) {
  return new Promise<void>(resolve => {
    const resume = () => { waiting.delete(resume); resolve(); };
    waiting.add(resume);
    signal.addEventListener('abort', resume, { once: true });
  });
}

async function sourceSize(path: string) {
  const bytes = await readFile(path);
  const size = bytes.toString('latin1', 0, 4) === '8BPS' ? { width: bytes.readUInt32BE(18), height: bytes.readUInt32BE(14) } : pngSize(bytes);
  if (!size) throw new Refusal('invalid_input', 'The fake engine reads PNG and PSD sources only.');
  return size;
}

function resized(size: { width: number; height: number }, steps: readonly AnyEngineStep[]) {
  return steps.reduce((current, step) => ['image.crop', 'image.imageSize'].includes(step.command)
    ? { width: Number(step.params.width), height: Number(step.params.height) } : current, size);
}

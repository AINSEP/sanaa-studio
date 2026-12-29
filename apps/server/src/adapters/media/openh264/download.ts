import { Readable, PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { downloadCopyAndClear, ManagedDownloadError } from '@jini-ai/platform';
import { openh264 } from '@sanaa/ffmpeg/openh264';
import unbzip2 from 'unbzip2-stream';
import { join } from 'node:path';

/** Jini verifies the decompressed ELF before it copies it out of the managed download. */
export async function downloadOpenH264(outputPath: string, staging: string, signal: AbortSignal) {
  await downloadCopyAndClear({
    basePath: join(staging, 'download'), bucket: 'openh264', fileName: openh264.file, outputPath, signal,
    payload: { url: openh264.url, checksum: { algorithm: 'sha256', value: openh264.sha256 } },
    fetch: (input, init) => fetchLibrary(input, { ...init, signal }),
  });
}

async function fetchLibrary(input: Parameters<typeof fetch>[0], init: RequestInit) {
  // A range of the decompressed bytes cannot be mapped to a range of the compressed response.
  if (new Headers(init.headers).has('range')) return new Response(null, { status: 416 });
  const response = await fetch(input, { ...init, redirect: 'error' });
  if (!response.ok || !response.body) return response;
  const decoded = new PassThrough();
  void pipeline(Readable.fromWeb(response.body), unbzip2(), decoded, { signal: init.signal ?? undefined })
    .catch(error => decoded.destroy(error));
  return new Response(Readable.toWeb(decoded) as ReadableStream<Uint8Array>);
}

export function downloadFailure(error: unknown) {
  return error instanceof ManagedDownloadError && error.code === 'checksum-mismatch'
    ? 'The Cisco OpenH264 binary did not match its pinned SHA-256.'
    : 'Studio could not download or unpack the Cisco OpenH264 binary.';
}

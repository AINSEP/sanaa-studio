import { Refusal } from '@sanaa/contracts';

export const catalogUnavailable = () => new Refusal('unavailable', 'The font catalog is offline. Try again when connected or import a local font.');

export async function fetchBytes(fetcher: typeof fetch, input: { url: string; limit: number; signal: AbortSignal }) {
  const response = await fetcher(input.url, { headers: { accept: '*/*' }, redirect: 'error', signal: input.signal });
  if (!response.ok || !response.body) throw catalogUnavailable();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.length;
      if (total > input.limit) throw new Refusal('unavailable', 'The font catalog response exceeded its download limit.');
      chunks.push(value);
    }
  } finally {
    // A failed cleanup must not replace the error that ended the download.
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

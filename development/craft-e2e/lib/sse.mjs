import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// Resolve the pinned registry package the Studio chat transport already uses.
const studioRequire = createRequire(new URL('../../../apps/studio/package.json', import.meta.url));
const { decodeSseFrames } = await import(pathToFileURL(studioRequire.resolve('@jini-ai/core/primitives')).href);

export async function* chatFrames(body) {
  for await (const { event, data } of decodeSseFrames({ source: body }, { flushFinalFrame: false, maxBufferChars: 1024 * 1024 })) {
    if (event && data) yield { event, data: JSON.parse(data) };
  }
}

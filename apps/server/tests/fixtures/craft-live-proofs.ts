import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';

/** What a proof may do with the installed engine: run one of its tools on the case's source or on an earlier result. */
export type Studio = {
  sourceId: string;
  call(tool: string, input: object): Promise<unknown>;
  /** Queues a job and waits for its end; `id` is also the result's Library ID when it succeeded. */
  job(tool: string, input: object): Promise<{ id: string; state: string; message: string | null }>;
  path(assetId: string): Promise<string>;
};

const run = promisify(execFile);

async function result(studio: Studio, tool: string, input: object) {
  const job = await studio.job(tool, input);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  return job.id;
}

/** How much neighbouring pixels of the first frame differ, on average; a blur lowers it. */
async function detail(studio: Studio, assetId: string) {
  const { stdout } = await run('ffmpeg', ['-nostdin', '-v', 'error', '-i', await studio.path(assetId),
    '-frames:v', '1', '-vf', 'scale=64:64', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { encoding: 'buffer', timeout: 30_000, maxBuffer: 1024 * 1024 });
  assert.equal(stdout.length, 64 * 64);
  let total = 0;
  for (let index = 1; index < stdout.length; index += 1) total += Math.abs(stdout.readUInt8(index) - stdout.readUInt8(index - 1));
  return total / (stdout.length - 1);
}

export async function proveBlurSettings(studio: Studio) {
  const apply = { assetId: studio.sourceId, effect: 'Gaussian Blur' };
  const sharp = await detail(studio, await result(studio, 'effect.apply', { ...apply, settings: { blurriness: 0 } }));
  const blurred = await detail(studio, await result(studio, 'effect.apply', { ...apply, settings: { blurriness: 40 } }));
  assert.ok(blurred < sharp / 2, 'blurriness 40 left ' + blurred + ' of ' + sharp);
  const refused = await studio.job('effect.apply', { ...apply, settings: { radius: 40 } });
  assert.equal(refused.state, 'failed', JSON.stringify(refused));
  assert.match(refused.message ?? '', /no setting "radius".*blurriness/);
}

const inspected = z.object({ inspection: z.string() });
const deck = z.object({ slides: z.array(z.object({ title: z.string().nullish() })) });

async function titles(studio: Studio, assetId: string) {
  const { inspection } = inspected.parse(await studio.call('deck.inspect', { assetId }));
  return deck.parse(JSON.parse(inspection)).slides.map(slide => slide.title ?? '');
}

export async function proveSlidePosition(studio: Studio) {
  const add = async (assetId: string, input: object) =>
    result(studio, 'deck.add_slide', { assetId, layout: 'titleAndContent', ...input });
  // Two added slides first, so that "last" and "second" differ whatever the fixture deck holds.
  const two = await add(await add(studio.sourceId, { title: 'Earlier slide' }), { title: 'Later slide' });
  const before = await titles(studio, two);
  assert.ok(before.length >= 3, JSON.stringify(before));
  assert.deepEqual(before.slice(-2), ['Earlier slide', 'Later slide']);
  const placed = await titles(studio, await add(two, { title: 'Placed slide', at: 1 }));
  assert.deepEqual(placed, [before[0], 'Placed slide', ...before.slice(1)]);
}

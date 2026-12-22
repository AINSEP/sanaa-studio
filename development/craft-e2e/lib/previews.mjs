import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { describe } from './files.mjs';
import { waitForJob } from './jobs.mjs';
import { localPdf, localVideo, sampleTimes, videoDuration } from './preview-local.mjs';

async function render(studio, { tool, name, input }) {
  const id = randomUUID();
  await studio.call(tool + '.' + name, { id, ...input });
  const job = await waitForJob(studio, { tool, id });
  if (job.state === 'queued' || job.state === 'running') {
    await studio.call(tool + '.job.cancel', { id });
    const final = await waitForJob(studio, { tool, id }, 10_000);
    throw new Error(tool + '.' + name + ' timed out (job ' + id + ', state ' + final.state + ').');
  }
  if (job.state !== 'succeeded') throw new Error(tool + '.' + name + ': ' + (job.message || job.state));
  return job;
}

async function studioVideo({ studio, asset, path, directory }, count) {
  const files = [];
  const milliseconds = asset.probe.durationMs || await videoDuration(path);
  for (const [index, atMs] of sampleTimes(milliseconds, count).entries()) {
    const { result } = await render(studio, { tool: 'video', name: 'poster', input: { assetId: asset.id, atMs } });
    const png = join(directory, 'studio-frame-' + (index + 1) + '.png');
    await studio.download(result.assetId, png);
    files.push(png);
  }
  return files;
}

async function studioPdf({ studio, asset, directory }, count) {
  const { pages } = await studio.call('pdf.inspect', { assetId: asset.id });
  const files = [];
  for (let page = 1; page <= Math.min(count, pages); page++) {
    const job = await render(studio, { tool: 'pdf', name: 'export', input: { assetId: asset.id, format: 'png', dpi: 96, pages: [page] } });
    const png = join(directory, 'studio-page-' + page + '.png');
    await studio.download(job.resultAssetIds[0], png);
    files.push(png);
  }
  return files;
}

async function studioDeck(input, count) {
  const { studio, asset, directory } = input;
  const job = await render(studio, { tool: 'deck', name: 'export', input: { assetId: asset.id, format: 'pdf' } });
  const pdf = { ...input, asset: { id: job.resultAssetIds[0] }, path: join(directory, 'deck-preview.pdf') };
  await studio.download(pdf.asset.id, pdf.path);
  return withFallback({ preferred: studioPdf, fallback: localPdf, input: pdf, count, source: 'pdftoppm' });
}

async function withFallback({ preferred, fallback, input, count, source }) {
  let studioError;
  if (input.studio) {
    try { return { source: 'Studio', files: await preferred(input, count) }; }
    catch (error) { studioError = describe(error); }
  }
  try { return { source, files: await fallback(input, count), studioError }; }
  catch (error) { return { source, files: [], studioError, error: describe(error) }; }
}

function strategy(asset) {
  if (asset.mime.startsWith('video/') || asset.mime === 'image/gif') {
    return { preferred: studioVideo, fallback: localVideo, source: 'ffmpeg' };
  }
  if (asset.mime === 'application/pdf') return { preferred: studioPdf, fallback: localPdf, source: 'pdftoppm' };
  if (asset.name.endsWith('.deckcraft') || asset.name.endsWith('.pptx')) return { deck: true };
}

export async function sampleArtifact({ studio, artifact, caseDirectory }, count) {
  const mode = strategy(artifact);
  if (!mode) return null;
  const directory = join(caseDirectory, 'previews', artifact.id);
  await mkdir(directory, { recursive: true });
  const input = { studio, asset: artifact, directory, durationMs: artifact.probe.durationMs, path: join(caseDirectory, artifact.path) };
  try {
    const previews = mode.deck ? await studioDeck(input, count) : await withFallback({ ...mode, input, count });
    if (previews.files.length === 0) previews.error ??= 'The renderer produced no preview images.';
    return { assetId: artifact.id, ...previews, files: previews.files.map(path => relative(caseDirectory, path)) };
  } catch (error) {
    return { assetId: artifact.id, files: [], error: describe(error) };
  }
}

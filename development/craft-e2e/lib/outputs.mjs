import { mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { describe } from './files.mjs';
import { sampleArtifact } from './previews.mjs';
import { added, snapshot } from './state.mjs';

const formats = {
  png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', gif: 'image/gif',
  mp4: 'video/mp4', wav: 'audio/wav', flac: 'audio/flac', pdf: 'application/pdf',
  srt: 'application/x-subrip', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function extension(asset) {
  const format = Object.keys(formats).find(key => formats[key] === asset.mime);
  if (format) return '.' + format;
  const suffix = extname(asset.name).toLowerCase();
  return /^\.[a-z0-9]{1,16}$/.test(suffix) ? suffix : '.bin';
}

export async function collectOutputs({ studio, baseline, run }) {
  const current = await snapshot(studio);
  const fresh = added([...baseline.available, ...baseline.trash], current.available);
  const derived = fresh.filter(asset => !asset.importReceipt);
  await mkdir(join(run.directory, 'files'), { recursive: true });
  for (const asset of derived) await retainAsset({ studio, asset, run });
}

async function retainAsset({ studio, asset, run }) {
  const { id, mime, name, bytes, probe, provenance } = asset;
  const path = join('files', id + extension(asset));
  try {
    await studio.download(id, join(run.directory, path));
    const artifact = { id, mime, name, bytes, probe, provenance, path };
    run.result.outputs.push(artifact);
    const preview = await sampleArtifact({ studio, artifact, caseDirectory: run.directory }, 3);
    if (preview) run.result.previews.push(preview);
  } catch (error) {
    run.result.errors.push({ stage: 'artifact', id, message: describe(error) });
  }
}

export function outputChecks(expected, outputs) {
  return expected.map(({ kind, operation, count = 1, checks }) => {
    const matches = outputs.filter(asset => asset.mime === formats[kind] && (!operation || asset.provenance?.operation === operation));
    return { kind, operation, count, checks, matches: matches.map(asset => asset.path), present: matches.length >= count };
  });
}

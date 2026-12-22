import { mkdir, rm } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { describe } from './files.mjs';
import { fileHash } from './fixtures.mjs';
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

export async function collectOutputs(run) {
  const { studio, baseline } = run;
  const current = await snapshot(studio);
  const before = [...baseline.available, ...baseline.trash];
  const fresh = added(before, current.available);
  await mkdir(join(run.directory, 'files'), { recursive: true });
  for (const asset of fresh.filter(row => !row.importReceipt)) await retainAsset({ studio, asset, run });
  const trashed = added(before, current.trash).map(row => ({ ...row, trashed: true }));
  for (const asset of [...fresh, ...trashed].filter(row => row.importReceipt)) await checkImport({ studio, asset, run });
}

/** Imported originals, compared byte for byte with the fixture that was uploaded. */
async function checkImport({ studio, asset, run }) {
  const { id, name, bytes, trashed = false, importReceipt } = asset;
  const fixture = run.fixtureUploads.find(upload => upload.uploadId === importReceipt.uploadId);
  const row = { id, name, bytes, trashed, fixture: fixture?.name };
  run.result.imports.push(row);
  if (trashed || !fixture) return;
  const path = join(run.directory, 'files', 'import-' + id);
  try {
    await studio.download(id, path);
    row.sha256 = await fileHash(path);
    row.unchanged = row.sha256 === fixture.sha256;
  } catch (error) {
    run.result.errors.push({ stage: 'import', id, message: describe(error) });
  } finally {
    await rm(path, { force: true });
  }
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

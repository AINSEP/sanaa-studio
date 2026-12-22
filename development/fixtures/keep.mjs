import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from './media.mjs';

/** Only macOS can encode the H.264 videos and speak the sentences. */
const fromMacos = name => /\.(mp4|wav)$/.test(name);

/** The macOS-made files already in the folder, unchanged since their manifest was written. Other platforms keep them. */
export async function keptFixtures(root, platform = process.platform) {
  if (platform === 'darwin') return [];
  const prior = await readFile(join(root, 'manifest.json'), 'utf8').then(JSON.parse, error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  // A set made elsewhere has no WAV files: there is nothing from macOS to keep.
  if (!prior?.files.some(file => file.name.endsWith('.wav'))) return [];
  const kept = [];
  for (const file of prior.files.filter(item => fromMacos(item.name))) {
    if (await sha256(join(root, file.name)).catch(() => undefined) === file.sha256) kept.push(file);
  }
  return kept;
}

/** The new manifest with each kept file standing in for, or added to, what this run made. */
export function withKept(manifest, kept) {
  if (kept.length === 0) return manifest;
  const names = new Set(kept.map(file => file.name));
  const spoken = kept.some(file => file.name.endsWith('.wav'));
  return { ...manifest, files: [...manifest.files.filter(file => !names.has(file.name)), ...kept],
    skipped: spoken ? [] : manifest.skipped };
}

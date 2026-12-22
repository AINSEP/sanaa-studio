import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { out, readJson, readOptional, writeJson } from './lib/files.mjs';
import { sampleArtifact } from './lib/previews.mjs';

const [id, requested = '3'] = process.argv.slice(2);
const count = Number(requested);
if (!/^[a-z0-9][a-z0-9-]*$/.test(id ?? '') || !Number.isInteger(count) || count < 1 || count > 12 || process.argv.length > 4) {
  throw new Error('Usage: node development/craft-e2e/frames.mjs <case-id> [count 1–12]');
}

const caseDirectory = join(out, id);
const { outputs, previews: original } = await readJson(join(caseDirectory, 'result.json'));
const previews = [];
for (const artifact of outputs) {
  const prior = original.find(item => item.assetId === artifact.id);
  // Deck inputs are already in Trash. Use the PDF made while the deck was live.
  const deck = /\.(deckcraft|pptx)$/i.test(artifact.name);
  const deckPdf = join('previews', artifact.id, 'deck-preview.pdf');
  if (deck && !await readOptional(join(caseDirectory, deckPdf), stat)) {
    previews.push(prior ?? { assetId: artifact.id, files: [], error: 'There is no retained deck preview PDF.' });
    continue;
  }
  const input = deck
    ? { ...artifact, name: 'deck-preview.pdf', mime: 'application/pdf', path: deckPdf }
    : artifact;
  const preview = await sampleArtifact({ artifact: input, caseDirectory }, count);
  if (preview) previews.push(preview.error && prior?.files.length ? prior : preview);
}
await writeJson(join(caseDirectory, 'frames.json'), previews);

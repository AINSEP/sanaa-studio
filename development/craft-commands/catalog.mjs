import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const counts = Object.freeze({
  materialcraft: 137, pdfcraft: 237, texturecraft: 257, deckcraft: 331, anicraft: 406, lightcraft: 434,
  soundcraft: 485, designcraft: 612, filmcraft: 748, effectcraft: 770, figcraft: 809, photocraft: 961,
  vectorcraft: 1740,
});

export async function catalog(engine) {
  if (!Object.hasOwn(counts, engine)) throw new Error('Unknown engine: ' + engine);
  const feature = new URL('../../features/' + engine + '/', import.meta.url);
  const release = (await import(new URL('index.ts', feature)))[engine + 'Release'];
  const data = JSON.parse(await readFile(new URL('catalog/' + release.version + '.json', feature), 'utf8'));
  const ids = data.commands.map(command => command.id);
  if (data.version !== release.version || ids.length !== counts[engine] || new Set(ids).size !== ids.length) {
    throw new Error(engine + ' no longer matches the expected pinned catalog.');
  }
  const signatures = Object.fromEntries(data.commands.map(command => [command.id, command.params]));
  return { engine, release, ids, signatures };
}

// FigCraft lists its commands as text: a count line, then one "id — label {params}" row each, "*" marking undoable ones.
export function textList(text) {
  const [head, ...lines] = String(text).split('\n');
  const count = /^(\d+) commands \(id — label/u.exec(head)?.[1];
  if (!count) return undefined;
  const ids = lines.flatMap(line => /^([^\s*]+)\*? — /u.exec(line)?.[1] ?? []);
  return ids.length === Number(count) ? ids : undefined;
}

export function difference(expected, actual) {
  const missing = (from, inList) => {
    const present = new Set(inList);
    return from.filter(id => !present.has(id)).toSorted();
  };
  return { missingLive: missing(expected, actual), missingCommitted: missing(actual, expected) };
}

export function sample(entries, percent, seed) {
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100 || !seed) throw new Error('Sampling needs a percent in (0, 100] and a seed.');
  const ranked = entries.map(value => ({ value, hash: digest(JSON.stringify([seed, value])) }));
  return ranked.toSorted((a, b) => a.hash.localeCompare(b.hash)).slice(0, Math.ceil(entries.length * percent / 100))
    .map(entry => entry.value);
}

export const digest = text => createHash('sha256').update(text).digest('hex');

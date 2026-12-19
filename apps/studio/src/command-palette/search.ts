type Searchable = { title: string; keywords: readonly string[] };

function normalize(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
}

function subsequenceScore(query: string, text: string) {
  let start = 0;
  let gaps = 0;
  for (const character of query) {
    const next = text.indexOf(character, start);
    if (next === -1) return 0;
    gaps += next - start;
    start = next + 1;
  }
  return 1 + 29 / (1 + gaps);
}

function matchScore(query: string, text: string) {
  if (query === text) return 100;
  if (text.startsWith(query)) return 80;
  if (text.includes(query)) return 60;
  return subsequenceScore(query, text);
}

export function scoreCommand(query: string, entry: Searchable) {
  const terms = normalize(query).split(/\s+/u).filter(Boolean);
  const title = normalize(entry.title);
  const keywords = entry.keywords.map(normalize);
  let score = 0;
  for (const term of terms) {
    const best = Math.max(matchScore(term, title) * 2, ...keywords.map(keyword => matchScore(term, keyword)));
    if (!best) return 0;
    score += best;
  }
  return score;
}

export function searchCommands<T extends Searchable>(entries: readonly T[], query: string): readonly T[] {
  if (!query.trim()) return entries;
  return entries.map(entry => ({ entry, score: scoreCommand(query, entry) }))
    .filter(result => result.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(result => result.entry);
}

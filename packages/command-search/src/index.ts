import { createMemoryCatalog } from '@jini-ai/core/tool-catalog-memory';
import { createToolSearchIndex, parseToolSearchQuery } from '@jini-ai/core/tool-search-ranker';
import { editorConcepts, editorWords } from './vocabulary.js';

/** One command of a pinned engine catalog. */
export type SearchableCommand = { id: string; label: string; params: string };
type Search = (text: string, limit: number) => SearchableCommand[];

const indexes = new WeakMap<readonly SearchableCommand[], Search>();

/** Rank plain-language editor commands over their IDs, labels and parameter docs. */
export function rankCommands(commands: readonly SearchableCommand[], text: string, limit: number): SearchableCommand[] {
  // Jini lists every row for a query without a word, which would rank nothing.
  if (!/[\p{L}\p{N}]/u.test(text) || limit <= 0) return [];
  let search = indexes.get(commands);
  if (!search) indexes.set(commands, search = indexCommands(commands));
  return search(text, limit);
}

function indexCommands(commands: readonly SearchableCommand[]): Search {
  const catalog = createMemoryCatalog(commands.map(({ id, label, params }) => ({ id, description: label, usageNotes: params })));
  const byId = new Map(commands.map(command => [command.id, command]));
  const exactIds = new Set(commands.map(command => command.id.toLowerCase()));
  let findIntent: ReturnType<typeof indexIntent> | undefined;

  return (text, limit) => {
    const baseline = catalog.search({ query: text }, { limit }).flatMap(hit => byId.get(hit.id) ?? []);
    if (exactIds.has(text.trim().toLowerCase())) return baseline;
    const query = editorWords(text);
    const concepts = editorConcepts(query);
    if (!concepts.length) return baseline;
    findIntent ??= indexIntent(commands);
    const preferred = findIntent({ query, concepts, first: baseline[0] });
    return preferred ? [preferred, ...baseline.filter(command => command !== preferred)].slice(0, limit) : baseline;
  };
}

type EditorQuery = { query: string; concepts: string[]; first: SearchableCommand | undefined };

function indexIntent(commands: readonly SearchableCommand[]) {
  const rows = commands.map(({ id, label, params }) => ({
    id: editorWords(id), description: editorWords(label), usageNotes: editorWords(params),
  }));
  const vocabularies = rows.map(row => new Set(editorConcepts(Object.values(row).join(' '))));
  const titles = rows.map(row => new Set(parseToolSearchQuery({ query: row.id + ' ' + row.description }).map(term => term.text)));
  const index = createToolSearchIndex({ rows });
  return ({ query, concepts, first }: EditorQuery) => {
    const terms = parseToolSearchQuery({ query }).map(term => term.text);
    const hits = index.search({ query }).filter(hit => concepts.every(concept => vocabularies[hit.index]!.has(concept)));
    const titleMatches = (index: number) => terms.filter(term => titles[index]!.has(term)).length;
    // A named operation or target is stronger evidence than a passing mention in parameter docs.
    const compare = (a: typeof hits[number], b: typeof hits[number]) =>
      titleMatches(b.index) - titleMatches(a.index) || b.matchedTermCoverage - a.matchedTermCoverage;
    const best = hits.sort(compare)[0];
    const existing = hits.find(hit => commands[hit.index] === first);
    if (!best || (existing && compare(best, existing) >= 0)) return undefined;
    return commands[best.index];
  };
}

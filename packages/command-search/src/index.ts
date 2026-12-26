import { createMemoryCatalog } from '@jini-ai/core/tool-catalog-memory';
import { createToolSearchIndex, parseToolSearchQuery, splitSearchWords, stemSearchWord } from '@jini-ai/core/tool-search-ranker';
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

// The engine's short label omits where the user can ask to split. The time parameter can take the playhead position.
function searchNotes({ id, params }: SearchableCommand) {
  return id === 'timeline.razor' ? params + ' Split a clip at the playhead.' : params;
}

function indexCommands(commands: readonly SearchableCommand[]): Search {
  const catalog = createMemoryCatalog(commands.map(command => ({ id: command.id, description: command.label, usageNotes: searchNotes(command) })));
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
    if (!preferred || dropsLiteralAction(text, { first: baseline[0], candidate: preferred })) return baseline;
    return [preferred, ...baseline.filter(command => command !== preferred)].slice(0, limit);
  };
}

const phrase = (text: string) => ' ' + splitSearchWords({ text }).join(' ') + ' ';

function dropsLiteralAction(query: string, { first, candidate }: { first?: SearchableCommand; candidate: SearchableCommand }) {
  if (!first) return false;
  // A literal action wins over its synonym. "New" describes the subject, so that command must also cover it.
  const action = editorWords(first.label);
  if (!editorConcepts(action).includes(action)) return false;
  const literal = phrase(first.label);
  if (!phrase(query).includes(literal) || phrase(candidate.id + ' ' + candidate.label).includes(literal)) return false;
  if (literal !== ' new ') return true;
  const subject = searchTerms(phrase(query).replace(literal, ' '));
  const covered = searchTerms(first.id + ' ' + first.label + ' ' + first.params);
  return subject.every(term => covered.includes(term));
}

type EditorQuery = { query: string; concepts: string[]; first: SearchableCommand | undefined };
const searchTerms = (query: string) => parseToolSearchQuery({ query }).map(term => term.text);

function indexIntent(commands: readonly SearchableCommand[]) {
  const rows = commands.map(command => ({
    id: editorWords(command.id), description: editorWords(command.label), usageNotes: editorWords(searchNotes(command)),
  }));
  const vocabularies = rows.map(row => new Set(editorConcepts(Object.values(row).join(' '))));
  const titles = rows.map(row => new Set(searchTerms(row.id + ' ' + row.description)));
  const index = createToolSearchIndex({ rows });
  return ({ query, concepts, first }: EditorQuery) => {
    const terms = searchTerms(query);
    const hits = index.search({ query }).filter(hit => concepts.every(concept => vocabularies[hit.index]!.has(concept)));
    const titleMatches = (index: number) => terms.filter(term => titles[index]!.has(term)).length;
    // A named operation or target is stronger evidence than a passing mention in parameter docs.
    const compare = (a: typeof hits[number], b: typeof hits[number]) =>
      titleMatches(b.index) - titleMatches(a.index) || b.matchedTermCoverage - a.matchedTermCoverage;
    const best = hits.sort(compare)[0];
    const existing = hits.find(hit => commands[hit.index] === first);
    if (!best || (existing && compare(best, existing) >= 0)) return undefined;
    const candidate = commands[best.index]!;
    const actions = new Set(concepts.map(word => stemSearchWord({ word })));
    const subject = terms.filter(term => !actions.has(term));
    if (first && !keepsSubject(subject, { first, candidate, insertion: concepts.includes('insert') })) return undefined;
    return candidate;
  };
}

function keepsSubject(subject: string[], { first, candidate, insertion }: { first: SearchableCommand; candidate: SearchableCommand; insertion: boolean }) {
  const words = (text: string) => new Set(splitSearchWords({ text }).map(word => stemSearchWord({ word })));
  const fields = (command: SearchableCommand) => ({ title: words(command.id + ' ' + command.label), notes: words(searchNotes(command)) });
  const leading = fields(first);
  const next = fields(candidate);
  const strength = (word: string, field: ReturnType<typeof fields>) => field.title.has(word) ? 2 : Number(field.notes.has(word));
  if (subject.some(word => strength(word, leading) > 0 && strength(word, next) === 0)) return false;
  if (!insertion) return true;
  if (subject.some(word => strength(word, next) < strength(word, leading))) return false;
  if (editorConcepts(editorWords(first.label)).includes(editorWords(first.label)) &&
      subject.length && !subject.some(word => next.title.has(word))) return false;
  // A mention of adding something in the parameter docs cannot break a tie on the subject.
  return editorConcepts(editorWords(candidate.id + ' ' + candidate.label)).includes('insert') ||
    subject.some(word => strength(word, next) > strength(word, leading));
}

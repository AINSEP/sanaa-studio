import { createMemoryCatalog } from '@jini-ai/core/tool-catalog-memory';

/** One command of a pinned engine catalog. */
export type SearchableCommand = { id: string; label: string; params: string };

type Search = (text: string, limit: number) => SearchableCommand[];

const indexes = new WeakMap<readonly SearchableCommand[], Search>();

/**
 * Up to `limit` commands that best match `text` over id, label and parameter docs, most relevant first. Unlike an exact
 * word match, a command need not hold every word. The index is built on the first search of each list and kept with it,
 * so a list that is never searched costs nothing.
 */
export function rankCommands(commands: readonly SearchableCommand[], text: string, limit: number): SearchableCommand[] {
  // Jini lists every row for a query without a word, which would rank nothing.
  if (!/[\p{L}\p{N}]/u.test(text)) return [];
  let search = indexes.get(commands);
  if (!search) indexes.set(commands, search = indexCommands(commands));
  return search(text, limit);
}

function indexCommands(commands: readonly SearchableCommand[]): Search {
  const catalog = createMemoryCatalog(commands.map(({ id, label, params }) => ({ id, description: label, usageNotes: params })));
  const byId = new Map(commands.map(command => [command.id, command]));
  return (text, limit) => catalog.search({ query: text }, { limit }).flatMap(hit => byId.get(hit.id) ?? []);
}

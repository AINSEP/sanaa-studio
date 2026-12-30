import { z } from 'zod';
import { rankCommands, type SearchableCommand } from '@sanaa/command-search';
import { defineTool, Refusal, type Tool } from '@sanaa/contracts';
import { historyCommands, historyReason, type HygienePolicy } from './hygiene.js';
import { CraftFailure, failureChars } from './job.js';

/** `unavailable` says why this command cannot run here; the engine still decides what it does with it. */
export const catalogEntry = z.object({ id: z.string(), label: z.string(), params: z.string(), unavailable: z.string().optional() });
export const catalogFile = z.object({ engine: z.string(), version: z.string(), commands: z.array(catalogEntry) });
/** The commands of one catalog version which cannot run here, grouped by the reason. */
export const unavailableFile = z.object({
  engine: z.string(), version: z.string(), groups: z.array(z.object({ reason: z.string().min(1), ids: z.array(z.string()).min(1) })),
});
export type CatalogEntry = z.output<typeof catalogEntry>;
export type Catalog = { version: string; commands: readonly CatalogEntry[]; byId: ReadonlyMap<string, CatalogEntry> };

export type CatalogOptions = Pick<HygienePolicy, 'revertTool'> & {
  /** Lists of commands which cannot run here, each an `unavailableFile`. */
  readonly unavailable?: readonly unknown[];
};

/**
 * Catalogs describe commands. The runtime engine decides which command IDs it accepts. With a `revertTool` they also mark
 * the history commands, which a policy naming that tool refuses.
 */
export function createCatalogs(engine: string, files: readonly [unknown, ...unknown[]], { unavailable = [], revertTool }: CatalogOptions = {}) {
  const reasons = unavailableReasons(engine, unavailable);
  const catalogs = files.map(raw => {
    const parsed = catalogFile.parse(raw);
    if (parsed.engine !== engine) throw new Error('Catalog engine must be ' + engine + '.');
    const commands = withoutHistory(marked(parsed.commands, reasons.get(parsed.version)), revertTool)
      .toSorted((a, b) => a.id < b.id ? -1 : Number(a.id > b.id));
    return { version: parsed.version, commands, byId: new Map(commands.map(command => [command.id, command])) };
  });
  const byVersion = new Map(catalogs.map(catalog => [catalog.version, catalog]));
  const newest = catalogs.reduce((latest, candidate) => compareVersions(candidate.version, latest.version) > 0 ? candidate : latest);
  return {
    catalogFor: (version: string): Catalog | undefined => byVersion.get(version),
    listingFor: (version: string): Catalog => byVersion.get(version) ?? newest,
    allCatalogs: (): readonly Catalog[] => catalogs,
  };
}

/** Each listed version's reason by command ID. */
function unavailableReasons(engine: string, files: readonly unknown[]) {
  return new Map(files.map(raw => {
    const { engine: owner, version, groups } = unavailableFile.parse(raw);
    if (owner !== engine) throw new Error('Unavailable command list engine must be ' + engine + '.');
    return [version, new Map(groups.flatMap(({ reason, ids }) => ids.map(id => [id, reason] as const)))];
  }));
}

function marked(commands: readonly CatalogEntry[], reasons: ReadonlyMap<string, string> | undefined): CatalogEntry[] {
  if (!reasons) return [...commands];
  const known = new Set(commands.map(command => command.id));
  const stray = [...reasons.keys()].filter(id => !known.has(id));
  if (stray.length) throw new Error('Unavailable commands missing from the catalog: ' + stray.join(', '));
  return commands.map(command => {
    const unavailable = reasons.get(command.id);
    return unavailable ? { ...command, unavailable } : command;
  });
}

function withoutHistory(commands: CatalogEntry[], revertTool: string | undefined): CatalogEntry[] {
  if (!revertTool) return commands;
  return commands.map(command => command.unavailable || !historyCommands.has(command.id)
    ? command : { ...command, unavailable: historyReason(revertTool) });
}

function compareVersions(left: string, right: string) {
  const parts = (version: string) => version.split(/[.-]/).map(part => Number.parseInt(part, 10) || 0);
  const [a, b] = [parts(left), parts(right)];
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

/**
 * One page of catalog rows whose ID or label contains every word of `query`, ignoring case, in ID order. `cursor` is
 * the last ID of the previous page; `next` is `null` on the last page.
 */
export function searchCatalog<T extends { id: string; label: string }>(commands: readonly T[], page: { query?: string; cursor?: string; limit: number }) {
  const words = (page.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const matches = commands.filter(command => {
    const text = (command.id + ' ' + command.label).toLowerCase();
    return words.every(word => text.includes(word)) && (page.cursor === undefined || command.id > page.cursor);
  });
  const rows = matches.slice(0, page.limit);
  return { rows, next: matches.length > rows.length ? rows.at(-1)?.id ?? null : null };
}

type Listed = SearchableCommand & Pick<CatalogEntry, 'unavailable'>;
export type CatalogRow = Pick<CatalogEntry, 'id' | 'label'> & { unavailable?: true };

/** A list row; only a command which cannot run here carries the mark. */
export function listRow({ id, label, unavailable }: Listed): CatalogRow {
  return unavailable ? { id, label, unavailable: true } : { id, label };
}

/** Ranked matches with the commands which run first. Each half keeps the order the ranking gave it. */
function rankRunnable(commands: readonly Listed[], query: string, limit: number): Listed[] {
  if (!commands.some(command => command.unavailable)) return rankCommands(commands, query, limit);
  const ranked: Listed[] = rankCommands(commands, query, commands.length);
  return ranked.toSorted((a, b) => Number(Boolean(a.unavailable)) - Number(Boolean(b.unavailable))).slice(0, limit);
}

export const catalogQuery = z.strictObject({
  query: z.string().max(128).optional(), cursor: z.string().max(128).optional(), limit: z.int().min(1).max(50).default(20),
});
export const commandQuery = z.strictObject({ command: z.string().min(1).max(128) });
/** How many ranked commands a searched first page adds as `best`. */
const bestLimit = 5;
/** How many ids an unknown command is answered with. */
const closestLimit = 3;
/** The most of one command's parameter docs a `best` row carries; a few commands document tens of thousands. */
const bestParamsChars = 1500;

function brief(command: SearchableCommand, describe: string): SearchableCommand {
  if (command.params.length <= bestParamsChars) return command;
  return { ...command, params: command.params.slice(0, bestParamsChars) + '… (cut; ' + describe + ' has all of it)' };
}

/**
 * What a searched first page adds to the exact word match: `best`, the top ranked commands with their params, and a
 * `note` when no command matched every word, so the empty list is not read as "nothing found". With nothing close either,
 * the note carries the module's `hint`. Later pages and requests without a query add nothing. `matched` is the number of
 * exact matches on this page. `describe` names the tool that has the whole of any params `best` cuts.
 */
export function bestCommands(commands: readonly Listed[], page: { query?: string; cursor?: string },
  { matched, describe, hint }: { matched: number; describe: string; hint?: string }) {
  if (!page.query || page.cursor !== undefined) return {};
  const best = rankRunnable(commands, page.query, bestLimit).map(command => brief(command, describe));
  if (!best.length) return matched ? {} : { note: 'No command matches these words. ' + (hint ?? 'Try other words, or list without a query.') };
  return matched ? { best } : { note: 'No command id or label has every word of the query. best holds the closest commands.', best };
}

/** A sentence naming the ids closest to one the list does not hold, or `''` when none is close. */
export function closestIds(commands: readonly Listed[], id: string) {
  const ids = rankRunnable(commands, id, closestLimit).map(command => command.id);
  return ids.length ? ' Closest ids: ' + ids.join(', ') + '.' : '';
}

const failedSteps = new WeakMap<object, string>();
/** Failures that the command's parameter docs can help with; a timeout or a missing engine is left as it is. */
const shapedCodes: ReadonlySet<string> = new Set(['invalid_input', 'not_found']);

const failedStep = (error: unknown) => typeof error === 'object' && error !== null ? failedSteps.get(error) : undefined;

/** Mark `error` as raised by `command`, one step of a run, so the module can add that command's parameter docs. */
export function atStep<E>(error: E, command: string | undefined): E {
  if (command !== undefined && typeof error === 'object' && error !== null) failedSteps.set(error, command);
  return error;
}

/** An error rebuilt from `original` (redacted, say) keeps its step mark. */
export const sameStep = <E>(original: unknown, rebuilt: E): E => atStep(rebuilt, failedStep(original));

/**
 * A failed step's error with what its command takes, or the closest ids when the catalog lacks the command. The
 * engine's reason is kept whole: only the added text is cut to fit `failureChars`. Other errors pass through.
 */
export function withShape(error: unknown, catalog: Pick<Catalog, 'commands' | 'byId'>): unknown {
  const command = failedStep(error);
  if (command === undefined || !(error instanceof Refusal || error instanceof CraftFailure) || !shapedCodes.has(error.code)) return error;
  const message = fitted(error.message, shapeOf(command, catalog));
  return error instanceof CraftFailure ? new CraftFailure(error.code, message, error.status) : new Refusal(error.code, message);
}

function shapeOf(command: string, { commands, byId }: Pick<Catalog, 'commands' | 'byId'>) {
  const entry = byId.get(command);
  if (!entry) return closestIds(commands, command).trim();
  if (entry.unavailable) return command + ' cannot run here: ' + entry.unavailable;
  return entry.params && command + ' takes: ' + entry.params;
}

/** `reason`, then on a new line as much of `added` as fits. */
function fitted(reason: string, added: string) {
  const room = failureChars - reason.length - 1;
  if (!added || room < 2) return reason;
  return reason + '\n' + (added.length > room ? added.slice(0, room - 1) + '…' : added);
}

export type CatalogTools = {
  list(page: z.output<typeof catalogQuery>): {
    catalog: string; note?: string; best?: Listed[]; commands: CatalogRow[]; next: string | null;
  };
  describe(query: z.output<typeof commandQuery>): CatalogEntry & { catalog: string };
};

type CatalogNames = { prefix: string; label: string; hint?: string };

export function catalogOperations(catalog: Catalog, { prefix, label, hint }: CatalogNames): CatalogTools {
  const search = { describe: prefix + '.describe_command', hint };
  return {
    list(page) {
      const result = searchCatalog(catalog.commands, page);
      const commands = result.rows.map(listRow);
      return { catalog: catalog.version, ...bestCommands(catalog.commands, page, { ...search, matched: commands.length }), commands, next: result.next };
    },
    describe({ command }) {
      const entry = catalog.byId.get(command);
      if (!entry) {
        throw new Refusal('not_found', 'This command is not in the pinned ' + label + ' catalog.' + closestIds(catalog.commands, command));
      }
      return { catalog: catalog.version, ...entry };
    },
  };
}


type CatalogToolset = CatalogNames & { catalog: Catalog };

/** `hint` is what a module's commands do not say for themselves; the search tool carries it. */
export function catalogToolset({ prefix, label, catalog, hint }: CatalogToolset): readonly Tool[] {
  const actions = catalogOperations(catalog, { prefix, label, hint });
  const searchNotes = 'best is ranked and carries params, so a command found there needs no describe_command call unless its params are cut; commands is the exact word match and can be empty while best is not. Pass the returned cursor to read the next page (later pages have no best). The engine decides which commands it can run. A command marked unavailable cannot run here; describe_command says why.';
  const [first] = catalog.commands;
  if (!first) throw new Error('The pinned ' + label + ' catalog is empty.');
  return [
    defineTool({ id: prefix + '.list_commands', risk: 'read', input: catalogQuery, example: { limit: 20 },
      description: 'Search and paginate the pinned ' + label + ' command catalog.\nUse when: Discovering which ' + label + ' engine commands exist, or finding the command for a task and its parameters.\nDon\'t use when: Reading the full parameter documentation for a known command ID — use ' + prefix + '.describe_command instead.\nArguments: query (optional string up to 128 chars; words describing the command or task), cursor (optional last command ID from previous page), limit (optional integer 1–50, default 20).\nReturns: Object with catalog (catalog version string), next (cursor string for the next page, or null), commands (array of { id, label }: the exact word match, every space-separated word of query in the ID or label, ignoring case, in ID order), and on a first page with a query best (up to 5 { id, label, params }, ranked by relevance over ID, label and parameter docs; a match need not hold every word) and note when commands is empty: best holds the closest commands, or is absent when none is close.\nSide effects: None; read-only search over the pinned catalog.\nFails when: invalid_input if query/cursor exceed 128 chars or limit is outside 1–50; unavailable if the module was removed.\nExample requests: "what commands does ' + label + ' support?"; "search ' + label + ' commands for export".',
      keywords: [label.toLowerCase() + ' commands', 'search catalog', 'list operations', 'available actions'],
      usageNotes: hint ? searchNotes + ' ' + hint : searchNotes,
      run: actions.list }),
    defineTool({ id: prefix + '.describe_command', risk: 'read', input: commandQuery, example: { command: first.id },
      description: 'Read the pinned ' + label + ' catalog entry and parameter documentation for a single command.\nUse when: Checking the exact parameters and usage of a specific ' + label + ' command ID found via ' + prefix + '.list_commands.\nDon\'t use when: Browsing or searching for command IDs — use ' + prefix + '.list_commands instead.\nArguments: command (required non-empty command ID string up to 128 chars).\nReturns: Object with catalog (version string), id, label, params (parameter documentation string), and unavailable (why it cannot run here) for a command which cannot.\nSide effects: None; read-only lookup in the pinned catalog.\nFails when: not_found if command is not in the pinned ' + label + ' catalog (the message names the closest IDs); invalid_input if command is empty or over 128 chars; unavailable if the module was removed.\nExample requests: "show parameters for this ' + label + ' command"; "how do I call this ' + label + ' operation?".',
      keywords: [label.toLowerCase() + ' command help', 'command parameters', 'describe operation', 'command docs'],
      usageNotes: 'The parameter documentation is data supplied by the engine catalog.', run: actions.describe }),
  ];
}

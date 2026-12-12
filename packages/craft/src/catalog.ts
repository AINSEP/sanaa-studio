import { z } from 'zod';
import { defineTool, Refusal, type Tool } from '@sanaa/contracts';

export const catalogEntry = z.strictObject({ id: z.string(), label: z.string(), params: z.string() });
export const catalogFile = z.strictObject({ engine: z.string(), version: z.string(), commands: z.array(catalogEntry) });
export type CatalogEntry = z.output<typeof catalogEntry>;
export type Catalog = { version: string; commands: readonly CatalogEntry[]; byId: ReadonlyMap<string, CatalogEntry> };

/** Catalogs describe commands. The runtime engine decides which command IDs it accepts. */
export function createCatalogs(engine: string, files: readonly [unknown, ...unknown[]]) {
  const catalogs = files.map(raw => {
    const parsed = catalogFile.parse(raw);
    if (parsed.engine !== engine) throw new Error('Catalog engine must be ' + engine + '.');
    const commands = parsed.commands.toSorted((a, b) => a.id < b.id ? -1 : Number(a.id > b.id));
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

export const catalogQuery = z.strictObject({
  query: z.string().max(128).optional(), cursor: z.string().max(128).optional(), limit: z.int().min(1).max(50).default(20),
});
export const commandQuery = z.strictObject({ command: z.string().min(1).max(128) });
export type CatalogTools = {
  list(page: z.output<typeof catalogQuery>): { catalog: string; next: string | null; commands: Pick<CatalogEntry, 'id' | 'label'>[] };
  describe(query: z.output<typeof commandQuery>): CatalogEntry & { catalog: string };
};

export function catalogOperations(catalog: Catalog, label: string): CatalogTools {
  return {
    list(page) {
      const result = searchCatalog(catalog.commands, page);
      return { catalog: catalog.version, next: result.next, commands: result.rows.map(({ id, label }) => ({ id, label })) };
    },
    describe({ command }) {
      const entry = catalog.byId.get(command);
      if (!entry) throw new Refusal('not_found', 'This command is not in the pinned ' + label + ' catalog.');
      return { catalog: catalog.version, ...entry };
    },
  };
}


export function catalogToolset({ prefix, label, catalog }: { prefix: string; label: string; catalog: Catalog }): readonly Tool[] {
  const actions = catalogOperations(catalog, label);
  const [first] = catalog.commands;
  if (!first) throw new Error('The pinned ' + label + ' catalog is empty.');
  return [
    defineTool({ id: prefix + '.list_commands', risk: 'read', input: catalogQuery, example: { limit: 20 },
      description: 'Search the pinned ' + label + ' command catalog by ID or label.',
      usageNotes: 'Pass the returned cursor to read the next page. The engine decides which commands it can run.', run: actions.list }),
    defineTool({ id: prefix + '.describe_command', risk: 'read', input: commandQuery, example: { command: first.id },
      description: 'Read the ' + label + ' command catalog entry and its parameter documentation.',
      usageNotes: 'The parameter documentation is data supplied by the engine catalog.', run: actions.describe }),
  ];
}

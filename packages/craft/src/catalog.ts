import { z } from 'zod';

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

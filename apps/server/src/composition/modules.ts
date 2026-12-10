import type { ModuleDefinition } from '@sanaa/contracts';
import { photocraftModule } from '@sanaa/photocraft';

/**
 * The module catalog. Modules are first-party code composed here: nothing is discovered, evaluated or loaded from a
 * URL or file. PhotoCraft is listed without an engine adapter until its native adapter lands, so adding it reports that
 * it is unavailable and registers nothing. Development modules load only when named, through a literal dynamic import,
 * so a server that does not ask for one never loads its code.
 */
export const productionModules: readonly ModuleDefinition[] = [photocraftModule()];

const development: Record<string, () => Promise<ModuleDefinition>> = {
  fixture: async () => (await import('@sanaa/fixture')).fixtureModule,
};

/** The catalog for this server: production modules plus any development modules named in a comma-separated list. */
export async function moduleCatalog(named: string | undefined): Promise<readonly ModuleDefinition[]> {
  const ids = (named ?? '').split(',').map(id => id.trim()).filter(Boolean);
  const unknown = ids.find(id => !Object.hasOwn(development, id));
  if (unknown) throw new Error('Unknown development module: ' + unknown);
  return [...productionModules, ...await Promise.all(ids.map(id => development[id]!()))];
}

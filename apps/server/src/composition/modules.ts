import { join } from 'node:path';
import type { ModuleDefinition } from '@sanaa/contracts';
import { pdfcraftEngineArtifact } from '@sanaa/pdfcraft';
import { photocraftModule, photocraftRelease } from '@sanaa/photocraft';
import { createPdfFiles } from '../adapters/filing/pdf.js';
import { createPhotocraftEngine } from '../adapters/photocraft/engine.js';

/** Where production engines are found: Sanaa's data directory, the platform, and `SANAA_PHOTOCRAFT_PATH` when set. */
export type EngineLocations = { root: string; windows: boolean; photocraftPath?: string };

/**
 * The production module catalog. Modules are first-party code composed here: nothing is discovered, evaluated or
 * loaded from a URL or file. PhotoCraft gets the native adapter for the separately installed `photocraft-cli`; while
 * that program is missing, adding the module reports that it is unavailable and registers nothing. The owner downloads
 * the program from the Modules tab, which is not offered when `SANAA_PHOTOCRAFT_PATH` names their own.
 */
export function productionModules(locations: EngineLocations): readonly ModuleDefinition[] {
  const engine = createPhotocraftEngine({ root: locations.root, platform: locations.windows ? 'win32' : process.platform, release: photocraftRelease, override: locations.photocraftPath, work: join(locations.root, 'work') });
  return [photocraftModule({ engine, customEngine: locations.photocraftPath !== undefined })];
}

export function productionPdfFiles({ root, windows }: Pick<EngineLocations, 'root' | 'windows'>) {
  return createPdfFiles({ root, platform: windows ? 'win32' : process.platform, override: process.env.SANAA_PDFCRAFT_PATH },
    { ...pdfcraftEngineArtifact, platforms: ['darwin', 'linux', 'win32'] });
}

const development: Record<string, () => Promise<ModuleDefinition>> = {
  fixture: async () => (await import('@sanaa/fixture')).fixtureModule,
};

/**
 * The catalog for this server: production modules plus any development modules named in a comma-separated list.
 * Development modules load only when named, through a literal dynamic import, so a server that does not ask for one
 * never loads its code.
 */
export async function moduleCatalog(named: string | undefined, locations: EngineLocations): Promise<readonly ModuleDefinition[]> {
  const ids = (named ?? '').split(',').map(id => id.trim()).filter(Boolean);
  const unknown = ids.find(id => !Object.hasOwn(development, id));
  if (unknown) throw new Error('Unknown development module: ' + unknown);
  return [...productionModules(locations), ...await Promise.all(ids.map(id => development[id]!()))];
}

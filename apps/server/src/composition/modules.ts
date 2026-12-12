import { join } from 'node:path';
import type { ModuleDefinition } from '@sanaa/contracts';
import { pdfcraftEngineArtifact } from '@sanaa/pdfcraft';
import { photocraftModule, photocraftRelease } from '@sanaa/photocraft';
import { createCraftEngine, type EngineLauncher } from '../adapters/craft/engine.js';
import { pinnedProgram } from '../adapters/craft/pinned.js';
import { pdfFiles, type PdfFiles } from '../adapters/pdfcraft/files.js';
import { createPhotocraftEngine } from '../adapters/photocraft/engine.js';

/** The data directory, host platform and optional executable overrides by engine ID. */
export type EngineLocations = { root: string; windows: boolean; paths?: Readonly<Record<string, string | undefined>> };

/**
 * The production module catalog. Modules are first-party code composed here: nothing is discovered, evaluated or
 * loaded from a URL or file. PhotoCraft gets the native adapter for the separately installed `photocraft-cli`; while
 * that program is missing, adding the module reports that it is unavailable and registers nothing. The owner downloads
 * the program from the Modules tab, which is not offered when `SANAA_PHOTOCRAFT_PATH` names their own.
 */
export function productionModules(locations: EngineLocations): readonly ModuleDefinition[] {
  return [
    productionPhotoModule(locations),
  ];
}

function productionPhotoModule({ root, windows, paths }: EngineLocations): ModuleDefinition {
  const override = paths?.photocraft;
  const engine = createPhotocraftEngine({ root, platform: windows ? 'win32' : process.platform, release: photocraftRelease, override, work: join(root, 'work') });
  return photocraftModule({ engine, customEngine: override !== undefined });
}

export function productionPdfFiles({ root, windows }: Pick<EngineLocations, 'root' | 'windows'>, launch?: EngineLauncher): PdfFiles {
  if (launch) return pdfFiles({ root, launch });
  const release = { ...pdfcraftEngineArtifact, platforms: ['darwin', 'linux', 'win32'] } as const;
  const options = { root, platform: windows ? 'win32' as const : process.platform, override: process.env.SANAA_PDFCRAFT_PATH };
  return createCraftEngine(options, pinnedProgram(release, 'PdfCraft'), launch => pdfFiles({ root, launch }));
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
  return [...productionModules(locations), ...await Promise.all(ids.map(loadDevelopment))];
}

function loadDevelopment(id: string): Promise<ModuleDefinition> {
  const load = Object.hasOwn(development, id) ? development[id] : undefined;
  if (!load) throw new Error('Unknown development module: ' + id);
  return load();
}

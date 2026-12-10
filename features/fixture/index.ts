import type { ModuleDefinition } from '@sanaa/contracts';
import { fixtureManifest } from './manifest.js';
import { fixtureTools } from './src/tools.js';

export { fixtureManifest } from './manifest.js';

/** The fixture module as server composition registers it. It is only in the development and test catalogs. */
export const fixtureModule: ModuleDefinition = {
  manifest: fixtureManifest,
  contribute: () => ({ derived: { 'fixture.inspect': 'read' }, tools: fixtureTools() }),
};

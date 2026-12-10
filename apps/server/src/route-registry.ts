import { builtinRoutes, createRouteTable, type RegistrySnapshot, type RouteTable } from '@sanaa/contracts';

/**
 * The active Studio registry: routes, sidebar entries, installed modules and slot contributions.
 * Only built-in pages are registered for now; module activation will publish its routes, sidebar entries and
 * slots here together with its tool batch. The revision follows the tool surface, so every activation change
 * raises it and Studio resyncs both its routes and its WebMCP catalog.
 */
export function createRouteRegistry(required: { tools: { revision(): number } }) {
  const table: RouteTable = createRouteTable(builtinRoutes);
  const revision = () => required.tools.revision();
  return {
    table: () => table,
    revision,
    snapshot: (): RegistrySnapshot => ({ revision: revision(), routes: [...table.routes], sidebar: [...table.sidebar], installed: [], slots: [] }),
  };
}
export type RouteRegistry = ReturnType<typeof createRouteRegistry>;

import { builtinRoutes, createRouteTable, knownSlots, Refusal, type ModuleManifest, type RegistrySnapshot, type RouteTable, type SlotContribution } from '@sanaa/contracts';

/** A validated registry state that has not been published yet. */
export type StagedRegistry = { readonly table: RouteTable; readonly installed: readonly string[]; readonly slots: readonly SlotContribution[] };

/**
 * The active Studio registry: routes, sidebar entries, installed modules and slot contributions. Module activation
 * stages the next state (validating every contribution against the built-ins and the other active modules), then
 * publishes it with its tool batch. The registry keeps its own activation revision, raised on every publish, because
 * a module may add a panel without adding a tool. The published revision adds the tool-surface revision, so it also
 * rises when only tools change: Studio refetches the snapshot and its WebMCP catalog whenever it rises.
 */
export function createRouteRegistry(required: { tools: { revision(): number } }) {
  let state = stageRegistry([]);
  let activations = 0;
  const revision = () => activations + required.tools.revision();
  return {
    table: () => state.table,
    revision,
    activations: () => activations,
    installed: () => state.installed,
    stage: stageRegistry,
    publish(next: StagedRegistry) { state = next; activations++; },
    snapshot: (): RegistrySnapshot => ({
      revision: revision(), routes: [...state.table.routes], sidebar: [...state.table.sidebar], installed: [...state.installed], slots: [...state.slots],
    }),
  };
}
export type RouteRegistry = ReturnType<typeof createRouteRegistry>;

/** Validate the registry for a set of active modules. A collision, duplicate contribution or unknown slot rejects the whole set. */
export function stageRegistry(modules: readonly ModuleManifest[]): StagedRegistry {
  const ids = modules.map(module => module.id);
  if (!distinct(ids)) throw new Refusal('conflict', 'This module is already active.');
  if (!distinct(modules.map(module => module.toolNamespace))) throw new Refusal('conflict', 'Another module already owns this tool namespace.');
  const table = conflicts(() => createRouteTable([...builtinRoutes, ...modules.flatMap(module => module.routes)]));
  const slots = modules.flatMap(module => module.slots);
  const unknown = slots.find(slot => !(knownSlots as readonly string[]).includes(slot.slotId));
  if (unknown) throw new Refusal('conflict', 'Studio has no ' + unknown.slotId + ' slot.');
  const views = [...slots.map(slot => slot.viewKey), ...table.routes.flatMap(route => route.viewKey ? [route.viewKey] : [])];
  if (!distinct(slots.map(slot => slot.id)) || !distinct(views)) throw new Refusal('conflict', 'A module contribution ID is already in use.');
  return { table, installed: ids, slots: [...slots].sort((a, b) => a.slotId.localeCompare(b.slotId) || a.order - b.order || a.id.localeCompare(b.id)) };
}

function distinct(values: readonly string[]) { return new Set(values).size === values.length; }

function conflicts<T>(work: () => T): T {
  try { return work(); }
  catch (error) { throw new Refusal('conflict', error instanceof Error && /Duplicate|overlap/.test(error.message) ? error.message : 'A module route is invalid.'); }
}

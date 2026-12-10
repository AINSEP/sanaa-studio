import { randomUUID } from 'node:crypto';
import {
  defineTool, moduleManifest, moduleRequest, Refusal, type Contributor, type ModuleDefinition, type ModuleListing, type ModuleManifest, type ModuleServices,
  type RouteTable,
} from '@sanaa/contracts';
import type { createApprovals } from './approvals.js';
import type { ModuleStore } from './adapters/sql/modules.js';
import type { RouteRegistry, StagedRegistry } from './route-registry.js';
import type { Activations } from './tool-operations.js';
import type { ToolHandle, ToolSurface } from './wiring.js';

type Activation = { manifest: ModuleManifest; token: string; handle: ToolHandle; controller: AbortController; dispose?(): Promise<void> };
type Required = {
  catalog: readonly ModuleDefinition[]; tools: ToolSurface; routes: RouteRegistry; store: ModuleStore;
  approvals: Pick<ReturnType<typeof createApprovals>, 'revoke'>;
  /** The Studio tool batch, rebuilt for each route table so `studio.navigate` and page context name the active pages. */
  studio(table: RouteTable): Contributor;
  /** The host services one activation may use; they refuse once its signal aborts. */
  services(moduleId: string, signal: AbortSignal): ModuleServices;
  report(error: unknown, step: string): void;
};
type Staged = {
  manifest: ModuleManifest; registry: StagedRegistry; controller: AbortController; change: ReturnType<ToolSurface['prepare']>; dispose?(): Promise<void>;
};
type Context = { required: Required; live: ReturnType<typeof createLive>; definitions: ReadonlyMap<string, ModuleDefinition> };

/**
 * Module lifecycle. Install validates and stages every contribution, records the module, then publishes its routes,
 * sidebar entries, slots and tools as one change; any failure before publication leaves Studio unchanged. Uninstall
 * closes the activation to new calls, revokes its approvals, aborts its jobs, detaches everything as one change, then
 * waits for the module to finish cleaning up. The owner-only lifecycle tools run in the dispatcher's write lane, so two
 * lifecycle changes never interleave. Module jobs publish their results outside the lane, so this wait cannot deadlock.
 */
export function createModules(required: Required) {
  const definitions = new Map(required.catalog.map(definition => [moduleManifest.parse(definition.manifest).id, definition]));
  const context: Context = { required, live: createLive(), definitions };
  const listing = () => catalog(context);
  const install = async (id: string) => { await installModule(context, id); return listing(); };
  const uninstall = async (id: string) => { await uninstallModule(context, id); return listing(); };
  return {
    activations: context.live.activations,
    catalog: listing,
    /** Attach the Studio batch, then restore installed modules. A module that no longer validates stays recorded but inactive. */
    async start() {
      [context.live.studio] = required.tools.prepare({ attach: [[required.studio(required.routes.table())]] }).commit();
      for (const id of await required.store.list()) {
        const definition = definitions.get(id);
        if (!definition) continue;
        try { activate(context, stage(context, definition)); }
        catch (error) { required.report(error, 'Restore the ' + id + ' module'); }
      }
    },
    install,
    uninstall,
    /** Abort every activation's jobs at shutdown without changing what is installed, then wait for each to clean up. */
    async close() {
      const active = [...context.live.active.values()];
      for (const activation of active) activation.controller.abort();
      await Promise.all(active.map(activation => release(context, activation)));
    },
    contributor: lifecycleTools({ install, uninstall }),
  };
}

/** The active modules, which tool belongs to which activation, and the Studio batch handle. */
function createLive() {
  const active = new Map<string, Activation>();
  const owners = new Map<string, string>();
  const open = new Set<string>();
  const signals = new Map<string, AbortSignal>();
  const activations: Activations = { tokenOf: id => owners.get(id), open: token => open.has(token), signalOf: token => signals.get(token) };
  return {
    active, activations, studio: undefined as ToolHandle | undefined,
    manifests: (except?: string) => [...active.values()].map(entry => entry.manifest).filter(manifest => manifest.id !== except),
    add(activation: Activation) {
      active.set(activation.manifest.id, activation);
      for (const id of activation.handle.ids) owners.set(id, activation.token);
      open.add(activation.token);
      signals.set(activation.token, activation.controller.signal);
    },
    /** Stop new calls first; the tools leave the surface in the same step that publishes the new registry. */
    close(activation: Activation) { open.delete(activation.token); },
    remove(activation: Activation) {
      active.delete(activation.manifest.id);
      signals.delete(activation.token);
      for (const id of activation.handle.ids) owners.delete(id);
    },
  };
}

function stage({ required, live }: Context, definition: ModuleDefinition): Staged {
  const manifest = moduleManifest.parse(definition.manifest);
  const registry = required.routes.stage([...live.manifests(), manifest]);
  const controller = new AbortController();
  let dispose: (() => Promise<void>) | undefined;
  try {
    const contribution = definition.contribute({ signal: controller.signal, services: required.services(manifest.id, controller.signal) });
    dispose = contribution.dispose?.bind(contribution);
    const declared = new Set(manifest.tools);
    if (contribution.tools.length !== declared.size || contribution.tools.some(tool => !declared.has(tool.id))) {
      throw new Refusal('conflict', 'The module tools do not match its manifest.');
    }
    if (contribution.tools.some(tool => required.tools.tools.has(tool.id))) throw new Refusal('conflict', 'A module tool ID is already in use.');
    const change = required.tools.prepare({ detach: live.studio ? [live.studio] : [], attach: [[required.studio(registry.table)], [contribution]] });
    return { manifest, registry, controller, change, dispose };
  } catch (error) {
    controller.abort();
    if (dispose) void release({ required }, { manifest, dispose });
    throw error;
  }
}

/** Wait for a stopped activation to clean up. A failed cleanup is reported, never thrown into the lifecycle change. */
async function release({ required }: Pick<Context, 'required'>, activation: { manifest: ModuleManifest; dispose?(): Promise<void> }) {
  try { await activation.dispose?.(); }
  catch (error) { required.report(error, 'Stop the ' + activation.manifest.id + ' module'); }
}

function activate({ required, live }: Context, staged: Staged) {
  try {
    const [studio, handle] = staged.change.commit();
    required.routes.publish(staged.registry);
    live.studio = studio;
    live.add({ manifest: staged.manifest, token: staged.manifest.id + '#' + randomUUID(), handle: handle!, controller: staged.controller, dispose: staged.dispose });
  } catch (error) {
    staged.controller.abort();
    void release({ required }, staged);
    throw error;
  }
}

async function installModule(context: Context, id: string) {
  const definition = context.definitions.get(id);
  if (!definition) throw new Refusal('not_found', 'This module is not in the catalog.');
  if (context.live.active.has(id)) return;
  const staged = stage(context, definition);
  try { await context.required.store.add(id); }
  catch (error) {
    staged.controller.abort();
    await release(context, staged);
    throw error;
  }
  try { activate(context, staged); }
  catch (error) {
    await context.required.store.remove(id);
    throw error;
  }
}

async function uninstallModule(context: Context, id: string) {
  const { required, live } = context;
  const activation = live.active.get(id);
  if (!activation) return;
  const registry = required.routes.stage(live.manifests(id));
  const change = required.tools.prepare({ detach: [activation.handle, ...(live.studio ? [live.studio] : [])], attach: [[required.studio(registry.table)]] });
  await required.store.remove(id);
  live.close(activation);
  required.approvals.revoke(activation.token);
  activation.controller.abort();
  [live.studio] = change.commit();
  required.routes.publish(registry);
  live.remove(activation);
  await release(context, activation);
}

function catalog({ definitions, live }: Context): ModuleListing[] {
  return [...definitions.values()].map(({ manifest }) => ({
    id: manifest.id, label: manifest.label, description: manifest.description, version: manifest.version, installed: live.active.has(manifest.id),
  }));
}

/** Owner-only: hidden from the agent catalog and the command surface, and refused on agent dispatch. */
function lifecycleTools(required: { install(id: string): Promise<ModuleListing[]>; uninstall(id: string): Promise<ModuleListing[]> }): Contributor {
  return { derived: { 'modules.install': 'write', 'modules.uninstall': 'write' }, tools: [
    defineTool({ id: 'modules.install', ownerOnly: true, risk: 'write', description: 'Add an optional module from the Studio catalog.',
      input: moduleRequest, example: { id: 'example-module' }, run: input => required.install(input.id) }),
    defineTool({ id: 'modules.uninstall', ownerOnly: true, risk: 'write', description: 'Remove an installed module and everything it added.',
      input: moduleRequest, example: { id: 'example-module' }, run: input => required.uninstall(input.id) }),
  ] };
}

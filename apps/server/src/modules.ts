import { randomUUID } from 'node:crypto';
import {
  defineTool, engineJobRequest, exampleId, moduleManifest, moduleRequest, Refusal, type Contributor, type EngineJob, type InstallableModule, type ModuleDefinition, type ModuleListing,
  type ModuleManifest, type ModuleServices, type RouteTable,
} from '@sanaa/contracts';
import type { createApprovals } from './approvals.js';
import type { ModuleStore } from './adapters/sql/modules.js';
import type { ModuleEngines } from './module-engines.js';
import type { RouteRegistry, StagedRegistry } from './route-registry.js';
import type { Activations } from './tool-operations.js';
import type { ToolHandle, ToolSurface } from './wiring.js';

type Activation = { manifest: ModuleManifest; token: string; handle: ToolHandle; controller: AbortController; dispose?(): Promise<void> };
type Required = {
  catalog: readonly ModuleDefinition[]; tools: ToolSurface; routes: RouteRegistry; store: ModuleStore;
  approvals: Pick<ReturnType<typeof createApprovals>, 'revoke'>;
  /** Engine downloads for modules that declare one. */
  engines: ModuleEngines;
  /** The Studio tool batch, rebuilt for each route table so `studio.navigate` and page context name the active pages. */
  studio(table: RouteTable, installable: () => readonly InstallableModule[]): Contributor;
  /** The host services one activation may use; they refuse once its signal aborts. */
  services(moduleId: string, signal: AbortSignal): ModuleServices;
  report(error: unknown, step: string): void;
};
type Staged = {
  manifest: ModuleManifest; registry: StagedRegistry; controller: AbortController; change: ReturnType<ToolSurface['prepare']>; dispose?(): Promise<void>;
};
/** `stranded` holds modules recorded as installed that could not start, for example because their engine is missing. */
type Context = { required: Required; live: ReturnType<typeof createLive>; definitions: ReadonlyMap<string, ModuleDefinition>; stranded: Set<string> };

/**
 * Module lifecycle. Install validates and stages every contribution, records the module, then publishes its routes,
 * sidebar entries, slots and tools as one change; any failure before publication leaves Studio unchanged. Uninstall
 * closes the activation to new calls, revokes its approvals, aborts its jobs, detaches everything as one change, then
 * waits for the module to finish cleaning up. The owner-only lifecycle tools run in the dispatcher's write lane, so two
 * lifecycle changes never interleave. Module jobs publish their results outside the lane, so this wait cannot deadlock.
 * A module may declare an engine program; the owner downloads it with `modules.engine.install`, which runs as a job
 * outside the lane, and Remove deletes the downloaded engine after the module has stopped.
 */
export function createModules(required: Required) {
  const definitions = new Map(required.catalog.map(definition => [moduleManifest.parse(definition.manifest).id, definition]));
  const context: Context = { required, live: createLive(), definitions, stranded: new Set() };
  const listing = () => catalog(context);
  const install = async (id: string, signal?: AbortSignal) => { await installModule(context, id, signal); return listing(); };
  const uninstall = async (id: string) => { await uninstallModule(context, id); return listing(); };
  return {
    activations: context.live.activations,
    catalog: listing,
    /**
     * Clear leftover engine downloads, attach the Studio batch, then restore installed modules. A module that no longer
     * validates, or whose engine is gone, stays recorded but inactive, and the Modules tab offers to reinstall it.
     */
    async start() {
      await required.engines.sweep().catch((error: unknown) => { required.report(error, 'Clear unfinished engine downloads'); });
      [context.live.studio] = required.tools.prepare({ attach: [[required.studio(required.routes.table(), () => installable(context))]] }).commit();
      for (const id of await required.store.list()) {
        const definition = definitions.get(id);
        if (!definition) continue;
        try { activate(context, await readyStage(context, definition)); }
        catch (error) { context.stranded.add(id); required.report(error, 'Restore the ' + id + ' module'); }
      }
    },
    install,
    uninstall,
    /** Abort every activation's jobs and engine downloads at shutdown without changing what is installed, then wait for each to clean up. */
    async close() {
      const active = [...context.live.active.values()];
      for (const activation of active) activation.controller.abort();
      await Promise.all([...active.map(activation => release(context, activation)), required.engines.close()]);
    },
    contributor: lifecycleTools({ install, uninstall, engine: engineActions(context) }),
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

function stage(context: Context, definition: ModuleDefinition): Staged {
  const { required, live } = context;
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
    const change = required.tools.prepare({ detach: live.studio ? [live.studio] : [], attach: [[required.studio(registry.table, () => installable(context))], [contribution]] });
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

async function readyStage(context: Context, definition: ModuleDefinition, signal = new AbortController().signal) {
  signal.throwIfAborted();
  await definition.checkReady?.(signal);
  signal.throwIfAborted();
  return stage(context, definition);
}

async function installModule(context: Context, id: string, signal?: AbortSignal) {
  const definition = context.definitions.get(id);
  if (!definition) throw new Refusal('not_found', 'This module is not in the catalog.');
  if (context.live.active.has(id)) return;
  if (definition.engine && context.required.engines.busy(id)) throw new Refusal('busy', 'This engine is still being downloaded or removed. Try again when it has finished.');
  const staged = await readyStage(context, definition, signal);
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
  context.stranded.delete(id);
}

/**
 * Stop the module (aborting and draining its jobs), forget it, then delete its downloaded engine. Refuses before
 * changing anything while that engine is still downloading.
 */
async function uninstallModule(context: Context, id: string) {
  const engine = context.definitions.get(id)?.engine;
  if (engine && context.required.engines.busy(id)) throw new Refusal('busy', 'This engine is still downloading. Cancel the download first.');
  await deactivate(context, id);
  if (context.stranded.delete(id)) await context.required.store.remove(id);
  if (engine) await context.required.engines.remove(id, engine);
}

async function deactivate(context: Context, id: string) {
  const { required, live } = context;
  const activation = live.active.get(id);
  if (!activation) return;
  const registry = required.routes.stage(live.manifests(id));
  const change = required.tools.prepare({ detach: [activation.handle, ...(live.studio ? [live.studio] : [])], attach: [[required.studio(registry.table, () => installable(context))]] });
  await required.store.remove(id);
  live.close(activation);
  required.approvals.revoke(activation.token);
  activation.controller.abort();
  [live.studio] = change.commit();
  required.routes.publish(registry);
  live.remove(activation);
  await release(context, activation);
}

function catalog({ definitions, live, required, stranded }: Context): ModuleListing[] {
  return [...definitions.values()].map(({ manifest, engine }) => ({
    id: manifest.id, label: manifest.label, description: manifest.description, version: manifest.version, installed: live.active.has(manifest.id),
    ...engine ? { engine: required.engines.describe(manifest.id, engine, live.active.has(manifest.id) || stranded.has(manifest.id)) } : {},
  }));
}

function installable(context: Context): InstallableModule[] {
  return catalog(context).flatMap(({ id, label, description, engine }) => {
    if (!engine?.sizeBytes || (engine.state !== 'absent' && engine.state !== 'missing')) return [];
    return [{ id, name: label, description, downloadBytes: engine.sizeBytes, state: 'install to use' }];
  });
}

type EngineActions = { install(id: string): EngineJob; get(id: string): EngineJob; cancel(id: string): EngineJob };

/**
 * Engine downloads for catalog modules. An engine that is already installed is never downloaded again, so a download
 * cannot swap the folder of an engine a module may be using; Remove and Install replace a broken one.
 */
function engineActions({ definitions, required }: Context): EngineActions {
  return {
    install(id) {
      const declaration = definitions.get(id)?.engine;
      if (!declaration) throw new Refusal('not_found', 'This module has no engine to download.');
      if (required.engines.describe(id, declaration, false).state === 'ready') throw new Refusal('conflict', 'This engine is already installed.');
      return required.engines.start(id, declaration);
    },
    get: id => required.engines.get(id),
    cancel: id => required.engines.cancel(id),
  };
}

type LifecycleActions = { install(id: string, signal?: AbortSignal): Promise<ModuleListing[]>; uninstall(id: string): Promise<ModuleListing[]>; engine: EngineActions };

/** Owner-only: hidden from the agent catalog and the command surface, and refused on agent dispatch. */
function lifecycleTools(required: LifecycleActions): Contributor {
  return {
    derived: { 'modules.install': 'write', 'modules.uninstall': 'write', 'modules.engine.install': 'write', 'modules.engine.job.get': 'read', 'modules.engine.cancel': 'write' },
    tools: [
      defineTool({ id: 'modules.install', ownerOnly: true, risk: 'write', description: 'Add an optional module from the Studio catalog.',
        input: moduleRequest, example: { id: 'example-module' }, run: (input, context) => required.install(input.id, context.signal) }),
      defineTool({ id: 'modules.uninstall', ownerOnly: true, risk: 'write', description: 'Remove a module, everything it added and the engine it downloaded.',
        input: moduleRequest, example: { id: 'example-module' }, run: input => required.uninstall(input.id) }),
      defineTool({ id: 'modules.engine.install', ownerOnly: true, risk: 'write', description: 'Download and check the engine program a catalog module needs. Returns a job.',
        input: moduleRequest, example: { id: 'example-module' }, run: input => required.engine.install(input.id) }),
      defineTool({ id: 'modules.engine.job.get', ownerOnly: true, risk: 'read', description: 'Get an engine download job: its phase, bytes and outcome.',
        input: engineJobRequest, example: { id: exampleId }, run: input => required.engine.get(input.id) }),
      defineTool({ id: 'modules.engine.cancel', ownerOnly: true, risk: 'write', serialize: false, description: 'Cancel a running engine download.',
        input: engineJobRequest, example: { id: exampleId }, run: input => required.engine.cancel(input.id) }),
    ],
  };
}

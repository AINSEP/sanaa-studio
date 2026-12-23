import { assertToolIsWirable, type AgentToolSideEffect } from '@jini-ai/core';
import { toolId, toolRisks, type Contributor, type Risk, type Tool } from '@sanaa/contracts';
import { z } from 'zod';

const sideEffect: Record<Risk, AgentToolSideEffect> = {
  read: 'none', write: 'mutates-durable-state', irreversible: 'deletes-durable-state', secret: 'mints-token', spend: 'mutates-durable-state',
};

/** Module contributors supply independent risks. The boot test pins the risks of built-in tools. */
export type ToolBatch = { tools: readonly Tool[]; derived?: Contributor['derived'] };

export function buildTools(contributors: readonly ToolBatch[]): Map<string, Tool> {
  const list = new Map<string, Tool>();
  for (const contribution of contributors) register(list, contribution);
  return list;
}

/** An opaque receipt for one attached batch. Detaching it removes exactly that batch. */
export type ToolHandle = { readonly ids: readonly string[] };
export type ToolSurface = ReturnType<typeof createToolSurface>;

/** Batches to detach and attach as one change. */
export type ToolChange = { detach?: readonly ToolHandle[]; attach?: readonly (readonly ToolBatch[])[] };

/**
 * The live server tool surface. A change attaches and detaches batches as one synchronous step: the tool map, the
 * published catalog and the revision move together, so callers never observe half a module. `prepare` validates
 * and builds every batch first; `commit` checks the change against the live map again and only then mutates it.
 */
export function createToolSurface() {
  const tools = new Map<string, Tool>();
  const live = new Set<ToolHandle>();
  let revision = 0;
  let catalog = registryDescriptors(tools);
  const publish = () => { revision++; catalog = registryDescriptors(tools); };
  const prepare = (change: ToolChange) => {
    const detach = change.detach ?? [];
    const batches = (change.attach ?? []).map(buildTools);
    return {
      commit(): ToolHandle[] {
        if (detach.some(handle => !live.has(handle)) || new Set(detach).size !== detach.length) throw new Error('A tool batch is no longer attached.');
        const leaving = new Set(detach.flatMap(handle => handle.ids));
        const incoming = batches.flatMap(batch => [...batch.keys()]);
        if (new Set(incoming).size !== incoming.length || incoming.some(id => tools.has(id) && !leaving.has(id))) throw new Error('Duplicate tool ID in the composition.');
        for (const handle of detach) { live.delete(handle); for (const id of handle.ids) tools.delete(id); }
        const handles = batches.map(batch => {
          for (const [id, tool] of batch) tools.set(id, tool);
          const handle: ToolHandle = Object.freeze({ ids: Object.freeze([...batch.keys()]) });
          live.add(handle);
          return handle;
        });
        if (leaving.size || incoming.length) publish();
        return handles;
      },
    };
  };
  return {
    tools: tools as ReadonlyMap<string, Tool>,
    revision: () => revision,
    catalog: (): readonly ToolDescriptor[] => catalog,
    prepare,
    attach: (batch: readonly ToolBatch[]): ToolHandle => prepare({ attach: [batch] }).commit()[0]!,
    detach(handle: ToolHandle) {
      if (!live.has(handle)) return false;
      prepare({ detach: [handle] }).commit();
      return true;
    },
  };
}

/** One tool as the published catalog describes it. */
export type ToolDescriptor = Pick<Tool, 'id' | 'description' | 'example' | 'risk' | 'usageNotes' | 'keywords'> & { inputSchema: Record<string, unknown> };

export function registryDescriptors(registry: ReadonlyMap<string, Tool>): ToolDescriptor[] {
  return [...registry.values()].map(({ id, description, input, example, risk, usageNotes, keywords }) => ({
    id, description, inputSchema: z.toJSONSchema(input, { io: 'input' }), example, risk, usageNotes, keywords,
  }));
}

function register(list: Map<string, Tool>, { tools, derived }: ToolBatch) {
  const risks = derived ?? toolRisks(tools);
  const effects = new Map(Object.entries(risks).map(([id, risk]) => [id, sideEffect[risk]]));
  for (const tool of tools) {
    toolId.parse(tool.id);
    if (list.has(tool.id)) throw new Error('Duplicate tool ID in the composition.');
    assertToolIsWirable({ toolId: tool.id, derivedRisk: effects, catalogEntry: {
      name: tool.id, description: tool.description, inputSchema: z.toJSONSchema(tool.input, { io: 'input' }),
      authorization: { permission: 'sanaa:tools' }, sideEffects: sideEffect[tool.risk],
    } });
    if (risks[tool.id] !== tool.risk) throw new Error('The independent tool risk does not agree with its declaration.');
    tool.input.parse(tool.example);
    list.set(tool.id, tool);
  }
  if (effects.size !== tools.length) throw new Error('Orphaned derived-risk entry.');
}

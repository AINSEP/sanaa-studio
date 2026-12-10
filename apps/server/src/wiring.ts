import { assertToolIsWirable, type AgentToolSideEffect } from '@jini-ai/core';
import { toolId, type Contributor, type Risk, type Tool } from '@sanaa/contracts';
import { z } from 'zod';

const sideEffect: Record<Risk, AgentToolSideEffect> = {
  read: 'none', write: 'mutates-durable-state', irreversible: 'deletes-durable-state', secret: 'mints-token', spend: 'mutates-durable-state',
};

export function buildTools(contributors: readonly Contributor[]) {
  const list = new Map<string, Tool>();
  for (const contribution of contributors) register(list, contribution);
  return list;
}

/** An opaque receipt for one attached batch. Detaching it removes exactly that batch. */
export type ToolHandle = { readonly ids: readonly string[] };
export type ToolSurface = ReturnType<typeof createToolSurface>;

/**
 * The live server tool surface. A batch attaches or detaches as one synchronous change: the tool map, the
 * published catalog and the revision move together, so callers never observe half a module.
 */
export function createToolSurface() {
  const tools = new Map<string, Tool>();
  const live = new Set<ToolHandle>();
  let revision = 0;
  let catalog = registryDescriptors(tools);
  const publish = () => { revision++; catalog = registryDescriptors(tools); };
  return {
    tools: tools as ReadonlyMap<string, Tool>,
    revision: () => revision,
    catalog: (): readonly ToolDescriptor[] => catalog,
    attach(batch: readonly Contributor[]): ToolHandle {
      const additions = buildTools(batch);
      for (const id of additions.keys()) if (tools.has(id)) throw new Error('Duplicate tool ID in the composition.');
      for (const [id, tool] of additions) tools.set(id, tool);
      const handle: ToolHandle = Object.freeze({ ids: Object.freeze([...additions.keys()]) });
      live.add(handle);
      if (additions.size) publish();
      return handle;
    },
    detach(handle: ToolHandle) {
      if (!live.delete(handle)) return false;
      for (const id of handle.ids) tools.delete(id);
      if (handle.ids.length) publish();
      return true;
    },
  };
}

export function agentVisible(tool: Pick<Tool, 'ownerOnly' | 'risk'>) {
  return !tool.ownerOnly && tool.risk !== 'secret';
}

/** One agent-visible tool as the published catalog describes it. */
export type ToolDescriptor = Pick<Tool, 'id' | 'description' | 'example' | 'risk' | 'usageNotes'> & { inputSchema: Record<string, unknown> };

export function registryDescriptors(registry: ReadonlyMap<string, Tool>): ToolDescriptor[] {
  return [...registry.values()].filter(agentVisible).map(({ id, description, input, example, risk, usageNotes }) => ({
    id, description, inputSchema: z.toJSONSchema(input, { io: 'input' }), example, risk, usageNotes,
  }));
}

function register(list: Map<string, Tool>, contribution: Contributor) {
  const derived = new Map(Object.entries(contribution.derived).map(([id, risk]) => [id, sideEffect[risk]]));
  for (const tool of contribution.tools) {
    toolId.parse(tool.id);
    if (list.has(tool.id)) throw new Error('Duplicate tool ID in the composition.');
    assertToolIsWirable({ toolId: tool.id, derivedRisk: derived, catalogEntry: {
      name: tool.id, description: tool.description, inputSchema: z.toJSONSchema(tool.input, { io: 'input' }),
      authorization: { permission: 'sanaa:tools' }, sideEffects: sideEffect[tool.risk],
    } });
    if (contribution.derived[tool.id] !== tool.risk) throw new Error('The independent tool risk does not agree with its declaration.');
    tool.input.parse(tool.example);
    list.set(tool.id, tool);
  }
  if (derived.size !== contribution.tools.length) throw new Error('Orphaned derived-risk entry.');
}

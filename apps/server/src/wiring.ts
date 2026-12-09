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

export function createToolRegistry(contributors: readonly Contributor[]) {
  const tools = buildTools(contributors);
  let revision = 0;
  return {
    tools: tools as ReadonlyMap<string, Tool>,
    revision: () => revision,
    install(contributor: Contributor) {
      const additions = buildTools([contributor]);
      for (const id of additions.keys()) if (tools.has(id)) throw new Error('Duplicate tool ID in the composition.');
      for (const [id, tool] of additions) tools.set(id, tool);
      if (additions.size) revision++;
    },
  };
}

export function agentVisible(tool: Pick<Tool, 'ownerOnly' | 'risk'>) {
  return !tool.ownerOnly && tool.risk !== 'secret';
}

export function registryDescriptors(registry: ReadonlyMap<string, Tool>) {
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

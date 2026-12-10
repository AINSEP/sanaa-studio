import { defineTool, empty, type ModuleDefinition, type Tool } from '@sanaa/contracts';
import { fixtureManifest } from '../manifest.js';

type Probe = Partial<Omit<ModuleDefinition['manifest'], 'tools'>> & { tools?: readonly Tool[]; signals?: AbortSignal[] };

/** A test-only module tool that always asks the owner, so approval revocation can be observed. */
export const gatedTool = (toolId: string) => defineTool({ id: toolId, description: 'A gated probe tool.', input: empty, example: {},
  risk: 'write', approval: 'always', run: () => toolId });
export const probeTool = (toolId: string) => defineTool({ id: toolId, description: 'A probe tool.', input: empty, example: {}, risk: 'read', run: () => toolId });

/**
 * A module definition built from the fixture manifest with any field replaced, for lifecycle edge cases: route
 * collisions, unknown slots, duplicate tools. Each activation's abort signal is pushed to `signals`.
 */
export function probeModule(overrides: Probe = {}): ModuleDefinition {
  const { tools = [probeTool('probe.read')], signals, ...manifest } = overrides;
  return {
    manifest: { ...fixtureManifest, id: 'probe', toolNamespace: 'probe', routes: [], slots: [], ...manifest, tools: tools.map(tool => tool.id) },
    contribute(activation) {
      signals?.push(activation.signal);
      return { derived: Object.fromEntries(tools.map(tool => [tool.id, tool.risk])), tools };
    },
  };
}

import type { Risk, Tool } from './tools.js';

/** The host's risk map, read from the tools themselves so the two cannot drift. */
export function toolRisks(tools: readonly Pick<Tool, 'id' | 'risk'>[]): Record<string, Risk> {
  return Object.fromEntries(tools.map(({ id, risk }) => [id, risk]));
}

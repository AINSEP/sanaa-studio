import { defineTool, id } from '@sanaa/contracts';
import { z } from 'zod';

/** One read-only tool: it counts the IDs it is given, so tests can see a module tool appear, run and disappear. */
export function fixtureTools() {
  return [
    defineTool({ id: 'fixture.inspect', risk: 'read', description: 'Count the selected canvas layers. A development fixture for the module host.',
      input: z.strictObject({ selectionIds: z.array(id).max(20) }), example: { selectionIds: [] },
      run: input => ({ count: input.selectionIds.length }) }),
  ];
}

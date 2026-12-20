import { defineTool, id } from '@sanaa/contracts';
import { z } from 'zod';

/** One read-only tool: it counts the IDs it is given, so tests can see a module tool appear, run and disappear. */
export function fixtureTools() {
  return [
    defineTool({ id: 'fixture.inspect', risk: 'read', description: 'Count the layer IDs it is given. A development fixture that tests use to check a module tool appearing, running and being removed.\nUse when: Testing that the module host attaches, runs and detaches a module tool.\nDon\'t use when: Reading a real Canvas selection (use canvas.interaction.get instead) or listing layers (use canvas.layers.list instead).\nArguments: selectionIds (array of 0–20 layer UUIDs).\nReturns: Object { count } with the number of IDs given.\nSide effects: None; it reads nothing and changes nothing.\nFails when: invalid_input if selectionIds is missing, holds a non-UUID or has more than 20 entries.\nExample requests: "run the fixture tool"; "count these three layer IDs with the fixture".',
      keywords: ['fixture', 'module host test', 'count selection'],
      input: z.strictObject({ selectionIds: z.array(id).max(20) }), example: { selectionIds: [] },
      run: input => ({ count: input.selectionIds.length }) }),
  ];
}

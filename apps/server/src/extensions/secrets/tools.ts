import { defineTool, empty, exampleId, id, label } from '@sanaa/contracts';
import { z } from 'zod';

const target = z.strictObject({ id, revision: z.number().int().positive() });
const value = z.string().min(1);
export const secretWrite = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), label, value }),
  target.extend({ action: z.literal('replace'), value }),
]);

type Secret = z.output<typeof target> & { label: string };

export type Secrets = {
  list(): Promise<Secret[]>;
  add(input: { label: string; value: string }): Promise<Secret>;
  replace(input: z.output<typeof target> & { value: string }): Promise<Secret>;
  remove(input: z.output<typeof target>): Promise<boolean>;
};

export function secretTools(secrets: Secrets) {
  return { tools: [
    defineTool({ id: 'secrets.list', description: 'List stored secret IDs, labels and revisions for connector setup or removal.',
      input: empty, example: {}, risk: 'read', run: () => secrets.list() }),
    defineTool({ id: 'secrets.remove', description: 'Delete a stored secret using its ID and current revision from secrets.list. Requires owner approval.',
      input: target, example: { id: exampleId, revision: 1 }, risk: 'irreversible', approval: 'always',
      run: async input => ({ removed: await secrets.remove(input) }) }),
  ] };
}

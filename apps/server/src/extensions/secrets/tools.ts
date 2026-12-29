import { defineTool, empty, exampleId, id, label, lookUp, unread } from '@sanaa/contracts';
import { z } from 'zod';
import type { secretEntry } from './entry.js';

const target = z.strictObject({ id, revision: z.number().int().positive() });
const endpoint = z.string().optional();
const value = z.string().min(1);
export const secretWrite = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), label, value, endpoint }),
  target.extend({ action: z.literal('replace'), value }),
  z.strictObject({ action: z.literal('supply'), entryId: id, value, endpoint }),
  z.strictObject({ action: z.literal('cancel'), entryId: id }),
]);

export type SecretTarget = z.output<typeof target>;
type Secret = SecretTarget & { label: string };

export type Secrets = {
  list(): Promise<Secret[]>;
  add(input: { label: string; value: string; endpoint?: string }): Promise<Secret>;
  replace(input: z.output<typeof target> & { value: string }): Promise<Secret>;
  remove(input: z.output<typeof target>): Promise<boolean>;
};

export function secretTools(secrets: Secrets, entry: ReturnType<typeof secretEntry>) {
  return { tools: [
    defineTool({ id: 'secrets.list', description: 'List stored secret IDs, labels and revisions for connector setup or removal.',
      input: empty, example: {}, risk: 'read', run: () => secrets.list() }),
    defineTool({ id: 'secrets.add', description: 'Ask the owner to enter a new secret in the Secrets page and save it. Send only the record label.',
      input: z.strictObject({ label }), example: { label: 'Service key' }, risk: 'write', serialize: false,
      run: (input, { signal }) => entry.request({ action: 'add', ...input }, signal) }),
    defineTool({ id: 'secrets.replace', description: 'Ask the owner to enter a replacement value on the Secrets page. Send the ID and current revision from secrets.list.',
      input: target, example: { id: exampleId, revision: 1 }, risk: 'write', serialize: false,
      run: (input, { signal }) => entry.request({ action: 'replace', ...input }, signal) }),
    defineTool({ id: 'secrets.remove', approvalLabel: 'Delete saved secret',
      approvalSubject: input => secretRemoval(secrets, input), description: 'Delete a stored secret using its ID and current revision from secrets.list. Requires owner approval.',
      input: target, example: { id: exampleId, revision: 1 }, risk: 'irreversible', approval: 'always',
      run: async input => ({ removed: await secrets.remove(input) }) }),
  ] };
}

async function secretRemoval(secrets: Secrets, { id, revision }: SecretTarget) {
  const secret = await lookUp(async () => (await secrets.list()).find(row => row.id === id && row.revision === revision));
  if (!secret) return unread('Delete a saved secret Studio could not identify (ID {id})?', id);
  return { sentence: 'Delete the saved secret {name}?', values: { name: secret.label }, covers: ['id', 'revision'] };
}

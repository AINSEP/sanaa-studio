import { outcome, refuse } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { checked, removed, section } from '../../shared/extension-data.js';

const target = z.object({ id: z.string(), revision: z.number() });
const secret = target.extend({ label: z.string() });
const pending = z.array(z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), entryId: z.string(), label: z.string() }),
  target.extend({ action: z.literal('replace'), entryId: z.string() }),
]));
const accepted = z.object({ accepted: z.literal(true) });

export function secretsData(api: StudioApi) {
  const list = section(() => api.invoke('secrets.list', {}), secret);
  async function owner(input?: unknown) {
    const reply = await api.request('/api/secrets', input ? {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    } : { cache: 'no-store' });
    const result = outcome.parse(await reply.json());
    return result.ok ? result : refuse(result.code, 'Check the credential fields and refresh the list.');
  }
  return { ...list, examples: [{ label: 'GitHub', endpoint: 'https://api.githubcopilot.com/mcp/' }, { label: 'Connector bearer token' }],
    pending: () => checked(owner(), pending),
    add: ({ label, value, endpoint }: { label: string; value: string; endpoint?: string }) =>
      checked(owner({ action: 'add', label, value, endpoint }), secret),
    replace: ({ id, revision }: z.output<typeof target>, value: string) => checked(owner({ action: 'replace', id, revision, value }), secret),
    supply: (entryId: string, value: string, endpoint?: string) => checked(owner({ action: 'supply', entryId, value, endpoint }), accepted),
    cancel: (entryId: string) => checked(owner({ action: 'cancel', entryId }), accepted),
    remove: ({ id, revision }: z.output<typeof target>, approval?: string) => checked(api.invoke('secrets.remove', { id, revision }, approval), removed),
  };
}

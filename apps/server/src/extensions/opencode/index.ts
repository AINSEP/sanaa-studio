import { OPENCODE_PROVIDER_KEYS } from '@jini-ai/agent-runtime/provider-env';
import { listProviderKeys, providerKeyFields } from '@jini-ai/core/provider-keys';
import { providerScope } from '@sanaa/chat-agent';
import type { SecretsVaultService } from '@jini-ai/platform/secrets/credential-sets';
import { ok, Refusal } from '@sanaa/contracts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, readJson } from '../../http/io.js';
import { cardValues, submission } from './card.js';

const providers = OPENCODE_PROVIDER_KEYS;

export function providerKeys(vault: Pick<SecretsVaultService, 'list' | 'put'>) {
  async function catalog() {
    const rows = await vault.list(providerScope);
    const saved = new Set(rows.filter(row => row.configured).map(row => row.binding));
    const page = listProviderKeys({ providers, savedNames: new Set() }, { limit: providers.length });
    return { providers: page.providers.map(provider => ({
      providerId: provider.providerId, label: provider.label, saved: saved.has(provider.providerId), helpUrl: provider.helpUrl,
      fields: providerKeyFields({ provider }).map(({ envName, label, required, secret }) =>
        ({ name: provider.fields ? envName : 'key', label, required, secret })), requiredOneOf: provider.requiredOneOf,
    })) };
  }
  async function save(input: unknown) {
    const parsed = submission.safeParse(input);
    if (!parsed.success || !providers.some(row => row.providerId === parsed.data.providerId)) {
      throw new Refusal('invalid_input', 'Choose a provider from the OpenCode list.');
    }
    const { providerId } = parsed.data;
    const payload = await cardValues(parsed.data);
    const row = (await vault.list(providerScope)).find(item => item.binding === providerId);
    await vault.put({ ...providerScope, binding: providerId, id: row?.id, expectedRevision: row?.revision ?? null,
      provider: null, label: providerId, meta: { credentialType: 'custom', worksFor: [] }, payload });
    return { saved: true, providerId };
  }
  return { async route({ req, res }: { req: IncomingMessage; res: ServerResponse }) {
    try { return json(res, ok(req.method === 'GET' ? await catalog() : await save(await readJson(req)))); }
    catch (error) {
      if (error instanceof Refusal) throw error;
      throw new Refusal('unavailable', 'Studio could not access the saved OpenCode keys.');
    }
  } };
}

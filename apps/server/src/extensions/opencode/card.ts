import { randomUUID } from 'node:crypto';
import { createCliProviderKeySaveAdapter } from '@jini-ai/agent-plugins/connect';
import { OPENCODE_PROVIDER_KEYS } from '@jini-ai/agent-runtime/provider-env';
import { createTimeoutScheduler } from '@jini-ai/daemon/scheduler';
import { askThenReport, createSurfaceExchangeStore } from '@jini-ai/daemon/surface-exchanges';
import { defineSecretCardTool } from '@jini-ai/ui/mcp-ui/secret-card';
import { Refusal } from '@sanaa/contracts';
import { z } from 'zod';

export const submission = z.strictObject({ providerId: z.string().min(1), values: z.record(z.string(), z.string()) });
const principalId = 'studio-owner';
const channel = 'mcp-ui';

// The page has already collected the owner's form. Deliver it once, privately, to Jini's card.
// Stage all validated fields for a single sealed write so a partial rotation cannot be used.
export async function cardValues({ providerId, values }: z.output<typeof submission>) {
  const id = randomUUID();
  const exchanges = createSurfaceExchangeStore({ scheduler: createTimeoutScheduler({}), clock: { nowMs: Date.now },
    idGenerator: { newId: () => id }, defaultChannel: channel });
  const fields: Record<string, string> = {};
  const handler = createCliProviderKeySaveAdapter({
    app: { appName: 'Studio', appVersion: '1' }, toolId: 'opencode.save', cards: { defineSecretCardTool },
    surfaceExchanges: exchanges, askThenReport, clis: () => [{ id: 'opencode', name: 'OpenCode', providerKeys: OPENCODE_PROVIDER_KEYS }],
    authorize: async ({ ctx }) => { if (ctx.principal.id !== principalId) throw new Error(); },
    save: async ({ envName, value }) => { fields[envName] = value; },
  });
  let submitted = false;
  const result = await handler({ principal: { id: principalId }, executionId: id, run: { id }, signal: AbortSignal.timeout(10000),
    input: { kind: 'cli-provider-key', target: 'opencode/' + providerId } }, {
    emitSurface: async () => {
      if (submitted) return;
      submitted = true;
      const answer = exchanges.deliver({ exchangeId: id, principalId, params: values }, { channel, respondedBy: 'human' });
      if (!answer.ok) throw new Error();
    },
  });
  if (!z.object({ saved: z.literal(true) }).safeParse(result).success) {
    throw new Refusal('invalid_input', 'Enter the required provider fields. Paste each key on one line.');
  }
  return fields;
}

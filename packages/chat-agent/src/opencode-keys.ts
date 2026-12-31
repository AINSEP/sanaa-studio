import { dirname } from 'node:path';
import { createProviderEnvResolver, OPENCODE_PROVIDER_KEYS } from '@jini-ai/agent-runtime/provider-env';
import { isProviderKeySaved, providerKeyFields } from '@jini-ai/core/provider-keys';
import type { VaultContext } from '@jini-ai/core/contracts/vault';
import { Refusal, type ProviderStatus, type WorkerTurn } from '@sanaa/contracts';
import { studioVault } from './sql/studio-vault.js';

export const providerScope = { workspaceId: 'studio-owner', kind: 'vendor', ownerKey: 'studio-opencode',
  principalId: null, binding: null } satisfies VaultContext;

const names = new Set(OPENCODE_PROVIDER_KEYS.flatMap(provider => providerKeyFields({ provider })
  .flatMap(field => [field.envName, ...(field.alsoReadFrom ?? [])])));

export function withoutProviderKeys(env: NodeJS.ProcessEnv) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !names.has(name.toUpperCase())));
}

type KeyVault = ReturnType<Awaited<ReturnType<typeof studioVault>>['scoped']>;
async function readVault<T>(state: string, read: (vault: KeyVault) => Promise<T>) {
  const { scoped, close } = await studioVault(dirname(state), true);
  try { return await read(scoped(providerScope)); }
  finally { close(); }
}

/** Discovery reads metadata only. A turn checks the actual selected provider separately. */
export async function withSavedStatus(state: string, rows: ProviderStatus[]) {
  const cli = rows.find(row => row.id === 'opencode');
  if (!cli?.installed || cli.auth === 'signed-in') return rows;
  const saved = await hasSavedKeys(state);
  return saved ? rows.map(row => row === cli ? { ...row, auth: 'signed-in' as const } : row) : rows;
}

export type SelectedKeys = { values: Record<string, string>; fingerprint?: string };
export async function selectedKeys(state: string, turn: Pick<WorkerTurn, 'provider' | 'model'>): Promise<SelectedKeys | undefined> {
  if (turn.provider !== 'opencode' || !turn.model || turn.model.startsWith('subq/')) return;
  const provider = OPENCODE_PROVIDER_KEYS.find(item => turn.model?.startsWith(item.providerId + '/'));
  if (!provider) return;
  const binding = provider.providerId;
  try {
    return await readVault(state, async vault => {
      const row = (await vault.list(providerScope)).find(entry => entry.binding === binding);
      if (!row) return;
      const resolver = createProviderEnvResolver({ cliProviderKeys: {}, baseEnv: {}, loginShell: null }, {
        providerKeys: { opencode: [provider] },
        savedKeys: async ({ names }) => {
          const record = await vault.get({ ...providerScope, binding, id: row.id });
          return Object.fromEntries(names.map(name => {
            const value = record?.payload?.[name];
            return [name, typeof value === 'string' ? value : undefined];
          }));
        },
      });
      const result = await resolver.resolve();
      const values = result.values.opencode ?? {};
      if (!isProviderKeySaved({ provider, savedNames: new Set(Object.keys(values)) })) throw new Error();
      return { values, fingerprint: result.fingerprints?.opencode };
    });
  } catch { throw new Refusal('unavailable', 'Studio could not open the saved key for this OpenCode provider.'); }
}

export function hasSavedKeys(state: string) {
  return readVault(state, async vault => (await vault.list(providerScope)).some(row => row.configured))
    .catch(() => false);
}

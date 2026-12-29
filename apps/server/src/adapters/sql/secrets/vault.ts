import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { VaultError, type VaultContext, type VaultSummary } from '@jini-ai/core/contracts/vault';
import { sqliteKernel } from '@jini-ai/db/kernel/sqlite';
import { migrate } from '@jini-ai/db/migrate';
import { SqlSecretsVaultRepo, secretsVaultMigrations, type SecretsVaultDatabase } from '@jini-ai/db/secrets-vault';
import { openNodeSqlite } from '@jini-ai/db/sqlite';
import { AesGcmSecretSealer, EnvOrFileKeyring } from '@jini-ai/platform/secrets';
import { createVaultMetaParsers, SecretsVaultService } from '@jini-ai/platform/secrets/credential-sets';
import { Refusal } from '@sanaa/contracts';
import type { ConnectorCredential } from '../../../extensions/connectors/tools.js';
import type { Secrets } from '../../../extensions/secrets/tools.js';

const scope = { workspaceId: 'studio-owner', kind: 'vendor', ownerKey: 'studio-secrets', principalId: null, binding: null } satisfies VaultContext;
const publicSummary = ({ id, label, revision }: VaultSummary) => ({ id, label, revision });

async function safeVaultCall<T>(operation: () => Promise<T>) {
  try { return await operation(); }
  catch (error) {
    if (error instanceof Refusal) throw error;
    if (error instanceof VaultError && error.code === 'conflict') {
      throw new Refusal('conflict', 'The secret label or revision has changed. Reload the list and try again.');
    }
    // Never send vault or adapter diagnostics to reporting, including errors on writes.
    throw new Refusal('unavailable', 'The credential operation could not be completed.');
  }
}

export async function openSecrets(root: string): Promise<Secrets & { close(): void; connectorCredential: ConnectorCredential }> {
  const db = openNodeSqlite(join(root, 'secrets.sqlite'));
  try {
    const kernel = sqliteKernel<SecretsVaultDatabase>({ source: db });
    await migrate({ kernel, ledgerTable: 'studio_vault_migrations', steps: secretsVaultMigrations });
    const repo = new SqlSecretsVaultRepo({ kernel });
    const sealed = await kernel.run(sql => sql.selectFrom('secrets_vault').select('id').where('sealed_ciphertext', 'is not', null).executeTakeFirst());
    const keyring = new EnvOrFileKeyring({ env: { read: () => undefined }, envVarName: 'SANAA_VAULT_KEY',
      keyFilePath: join(root, 'secrets.key'), hkdfSalt: 'sanaa-studio-vault', allowFileFallback: true,
      // Missing key material must not be replaced when there are records sealed by the old key.
      allowFileAutoGenerate: sealed === undefined });
    const vault = new SecretsVaultService({ repo, keyring, sealer: new AesGcmSecretSealer({ keyring }),
      metaParsers: createVaultMetaParsers({}), newId: randomUUID, now: () => new Date().toISOString(),
      authorize: async ({ context }) => {
        if (context.workspaceId !== scope.workspaceId || context.kind !== scope.kind ||
          context.ownerKey !== scope.ownerKey || context.principalId !== scope.principalId) {
          throw new Refusal('unavailable', 'The credential operation could not be completed.');
        }
      },
    });
    return {
      close: () => db.close(),
      list: () => safeVaultCall(async () => (await vault.list(scope)).map(publicSummary)),
      add: ({ label, value, endpoint }) => safeVaultCall(async () => publicSummary(await vault.put({
        ...scope, label, provider: null, meta: { credentialType: 'custom', worksFor: [] },
        payload: { value, ...(endpoint === undefined ? {} : { endpoint }) }, expectedRevision: null,
      }))),
      replace: ({ id, revision, value }) => safeVaultCall(async () => {
        const existing = await vault.get({ ...scope, id });
        if (!existing) throw new Refusal('not_found', 'Secret not found.');
        const { label, meta } = existing.summary;
        // Keep the endpoint inside the authenticated payload so a metadata edit cannot redirect the key.
        return publicSummary(await vault.put({ ...scope, id, label, provider: null, meta,
          payload: { ...existing.payload, value }, expectedRevision: revision }));
      }),
      connectorCredential: id => safeVaultCall(async () => {
        const record = await vault.get({ ...scope, id });
        const endpoint = record?.payload?.endpoint;
        const token = record?.payload?.value;
        if (typeof endpoint !== 'string' || typeof token !== 'string') {
          throw new Refusal('not_found', 'No connector endpoint is assigned to this secret.');
        }
        return { endpoint, token };
      }),
      remove: ({ id, revision }) => safeVaultCall(() => vault.delete({ ...scope, id, expectedRevision: revision })),
    };
  } catch {
    db.close();
    throw new Refusal('unavailable', 'The credentials vault could not be opened.');
  }
}

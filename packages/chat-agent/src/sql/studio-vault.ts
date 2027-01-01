import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { type VaultContext } from '@jini-ai/core/contracts/vault';
import { sqliteKernel } from '@jini-ai/db/kernel/sqlite';
import { migrate } from '@jini-ai/db/migrate';
import { SqlSecretsVaultRepo, secretsVaultMigrations, type SecretsVaultDatabase } from '@jini-ai/db/secrets-vault';
import { openNodeSqlite } from '@jini-ai/db/sqlite';
import { AesGcmSecretSealer, EnvOrFileKeyring } from '@jini-ai/platform/secrets';
import { createVaultMetaParsers, SecretsVaultService } from '@jini-ai/platform/secrets/credential-sets';
import { Refusal } from '@sanaa/contracts';

/** Both processes open the same encrypted store. Only the server creates and migrates it. */
export async function studioVault(root: string, worker = false) {
  const db = openNodeSqlite(join(root, 'secrets.sqlite'), worker ? { readonly: true, fileMustExist: true } : {});
  try {
    const kernel = sqliteKernel<SecretsVaultDatabase>({ source: db });
    if (!worker) await migrate({ kernel, ledgerTable: 'studio_vault_migrations', steps: secretsVaultMigrations });
    const repo = new SqlSecretsVaultRepo({ kernel });
    const sealed = await kernel.run(sql => sql.selectFrom('secrets_vault').select('id').where('sealed_ciphertext', 'is not', null).executeTakeFirst());
    const keyring = new EnvOrFileKeyring({ env: { read: () => undefined }, envVarName: 'SANAA_VAULT_KEY',
      keyFilePath: join(root, 'secrets.key'), hkdfSalt: 'sanaa-studio-vault', allowFileFallback: true,
      // Missing key material must not be replaced when there are records sealed by the old key.
      allowFileAutoGenerate: !worker && sealed === undefined });
    const scoped = (scope: VaultContext) => new SecretsVaultService({ repo, keyring, sealer: new AesGcmSecretSealer({ keyring }),
      metaParsers: createVaultMetaParsers({}), newId: randomUUID, now: () => new Date().toISOString(),
      authorize: async ({ context }) => {
        if (context.workspaceId !== scope.workspaceId || context.kind !== scope.kind ||
          context.ownerKey !== scope.ownerKey || context.principalId !== scope.principalId) {
          throw new Refusal('unavailable', 'The credential operation could not be completed.');
        }
      },
    });
    return { scoped, close: () => { db.close(); } };
  } catch {
    db.close();
    throw new Refusal('unavailable', 'The credentials vault could not be opened.');
  }
}

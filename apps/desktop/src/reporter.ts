import { randomBytes } from 'node:crypto';
import { createFileLogger } from '@jini-ai/desktop-host';
import { createNoopObservabilityPort, type ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { mintToolErrorId } from '@jini-ai/core/errors/error-id';
import { createErrorReporter } from '@jini-ai/core/errors/reporter';
import jiniCore from '@jini-ai/core/package.json' with { type: 'json' };

/** Errors go to a local file and stderr, so an error ID shown in a dialog can be found again. Nothing is sent out. */
export function createDesktopReporter({ logPath, version, observability }: { logPath: string; version: string; observability?: ObservabilityPort }) {
  const logger = createFileLogger({ logPath });
  const reporter = createErrorReporter({ logger, observability: observability ?? createNoopObservabilityPort({}),
    versions: { app: version, jini: jiniCore.version }, catalog: createErrorCatalog({ sentences: [], scopes: [] }),
    ids: { newId: () => mintToolErrorId({ randomHex: ({ bytes }) => randomBytes(bytes).toString('hex') }) },
    clock: { nowMs: () => Date.now() },
  });
  return { logger, reporter };
}

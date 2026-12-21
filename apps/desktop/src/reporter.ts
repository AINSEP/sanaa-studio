import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createFileLogger } from '@jini-ai/desktop-host';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { mintToolErrorId } from '@jini-ai/core/errors/error-id';
import { createErrorReporter } from '@jini-ai/core/errors/reporter';
import jiniCore from '@jini-ai/core/package.json' with { type: 'json' };

/** Errors go to a local file and stderr, so an error ID shown in a dialog can be found again. Nothing is sent out. */
export function createDesktopReporter({ logPath }: { logPath: string }) {
  // The file logger drops lines without an error when its folder is missing.
  mkdirSync(dirname(logPath), { recursive: true });
  const logger = createFileLogger({ logPath });
  const reporter = createErrorReporter({ logger, observability: createNoopObservabilityPort({}),
    versions: { app: '0.1.0', jini: jiniCore.version }, catalog: createErrorCatalog({ sentences: [], scopes: [] }),
    ids: { newId: () => mintToolErrorId({ randomHex: ({ bytes }) => randomBytes(bytes).toString('hex') }) },
    clock: { nowMs: () => Date.now() },
  });
  return { logger, reporter };
}

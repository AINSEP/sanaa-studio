import { createGuardedFileReader, createNodeGuardedReaderFilesystem } from '@jini-ai/platform/fs/guarded-reader';
import { createWindowsGuardedReaderFilesystem } from '@jini-ai/platform/fs/guarded-reader/windows';
import { mediaFileExtension } from '@jini-ai/cms/media/import';
import { maxMediaBytes } from '@sanaa/contracts';
import { signatureBytes } from '../adapters/media/signatures.js';

export function generatedName(contentType: string) {
  return 'Generated.' + mediaFileExtension({ contentType });
}

export async function localResult<T>(rootPath: string, relativePath: string, signal: AbortSignal | undefined,
  consume: (input: { length: number; chunks: AsyncIterable<Uint8Array> }) => Promise<T>) {
  const filesystem = process.platform === 'win32' ? createWindowsGuardedReaderFilesystem({}) : createNodeGuardedReaderFilesystem({});
  // Jini accepts linked roots. A running chat must keep the root it was granted at launch.
  if (filesystem.realpathSync(rootPath) !== rootPath) throw new Error("Chat folder changed.");
  const reader = createGuardedFileReader({ rootPath, filesystem,
    denyRules: { segments: new Set(['.git', '.ssh', '.aws', '.gnupg']), filenamePatterns: [/^\.env(?:\.|$)/i] },
    limits: { maxFileBytes: maxMediaBytes, binarySniffBytes: signatureBytes, maxListedFiles: 1, maxWalkDepth: 1, maxWalkEntries: 1 },
  }, { descriptorRead: { rejectGrowth: true } });
  return reader.withGuardedBinaryStream({ relativePath, maxBytes: maxMediaBytes, consume }, { signal });
}

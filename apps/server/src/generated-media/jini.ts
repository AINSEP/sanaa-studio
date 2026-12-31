import type { MediaRenderResult } from '@jini-ai/core/contracts/site/media-provider-contribution';
import { createHttpClient, createNodeGuardedHttpPorts } from '@jini-ai/platform/http/guarded';
import { createGuardedFileReader, createNodeGuardedReaderFilesystem } from '@jini-ai/platform/fs/guarded-reader';
import { createWindowsGuardedReaderFilesystem } from '@jini-ai/platform/fs/guarded-reader/windows';
import { fetchImage, mediaFileExtension, validateImageBytes } from '@jini-ai/cms/media/import';
import { acceptedMime, maxImageBytes, maxMediaBytes, mediaKindOf } from '@sanaa/contracts';
import { mimeType, signatureBytes } from '../adapters/media/signatures.js';

export function generatedName(contentType: string) {
  return 'Generated.' + mediaFileExtension({ contentType });
}

export async function localResult<T>({ rootPath, relativePath, signal }: { rootPath: string; relativePath: string; signal?: AbortSignal },
  consume: (input: { length: number; chunks: AsyncIterable<Uint8Array> }) => Promise<T>) {
  return mediaReader(rootPath).withGuardedBinaryStream({ relativePath, maxBytes: maxMediaBytes, consume }, { signal });
}

export function outputPaths(rootPath: string, prefix?: string) {
  const reader = mediaReader(rootPath, true);
  if (!reader) return [];
  const { files, truncated } = reader.list({}, { relativePath: prefix });
  if (truncated) throw new Error('Incomplete media listing.');
  return prefix ? files.map(file => prefix + '/' + file) : files;
}

function mediaReader(rootPath: string): ReturnType<typeof createGuardedFileReader>;
function mediaReader(rootPath: string, listing: true): ReturnType<typeof createGuardedFileReader> | undefined;
function mediaReader(rootPath: string, listing = false) {
  const filesystem = process.platform === 'win32' ? createWindowsGuardedReaderFilesystem({}) : createNodeGuardedReaderFilesystem({});
  if (listing && !filesystem.existsSync(rootPath)) return;
  // Jini accepts linked roots. A running chat must keep the root it was granted at launch.
  if (filesystem.realpathSync(rootPath) !== rootPath) throw new Error('Chat folder changed.');
  return createGuardedFileReader({ rootPath, filesystem,
    denyRules: { segments: new Set(['.git', '.ssh', '.aws', '.gnupg']), filenamePatterns: [/^\.env(?:\.|$)/i] },
    limits: { maxFileBytes: maxMediaBytes, binarySniffBytes: signatureBytes, maxListedFiles: 4096, maxWalkDepth: 12, maxWalkEntries: 8192 },
  }, { descriptorRead: { rejectGrowth: true } });
}

export type Render = { result: MediaRenderResult } | { url: string };
export const allowedContentTypes = new Set(acceptedMime.options.filter(mime =>
  ['image', 'vector', 'audio', 'video'].includes(mediaKindOf(mime))));
const policy = { allowedContentTypes, maxBytes: maxImageBytes,
  sniffer: { sniff: ({ bytes }: { bytes: Uint8Array }) => mimeType(Buffer.from(bytes.subarray(0, signatureBytes))) } };

export async function providerBytes(render: Render, signal?: AbortSignal) {
  if ('result' in render) {
    const { bytes } = render.result;
    validateImageBytes({ ...policy, source: 'generated', bytes, bytesTruncated: false });
    return bytes;
  }
  const httpClient = createHttpClient({ ...createNodeGuardedHttpPorts({}), userAgent: 'Studio',
    policy: { allowedSchemes: ['https'], denyPrivateAddresses: true, devHostAllowlist: [], maxRedirects: 0,
      connectTimeoutMs: 10_000, maxResponseBytes: policy.maxBytes, maxDecompressedBytes: policy.maxBytes } });
  const { bytes } = await fetchImage({ ...policy, url: render.url, httpClient,
    outboundGuard: { send: ({ request }) => httpClient.send({ request: { ...request, signal, bodyAs: 'bytes', totalDeadlineMs: 20_000 } }) } });
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

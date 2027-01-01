import { editorConnectionPath, editorTransferPath, failure, maxMediaBytes, mediaLimitMessage, outcome, rasterMime, type EditorConnection } from '@sanaa/contracts';
import { z } from 'zod';

/** `studio.navigate` results and the server's navigation state. The route is checked against the active registry where it is used. */
export const navigation = z.object({ route: z.string(), version: z.number() });
export const navigationState = navigation.extend({ registryRevision: z.number().int().nonnegative() });
/** The tool list and the registry revision it belongs to, the same counter as `registryRevision` above. */
const securedCatalog = z.object({ revision: z.number().int().nonnegative(), tools: z.array(z.object({
  id: z.string(), description: z.string(), inputSchema: z.unknown(), risk: z.string(),
  purpose: z.string().optional(), usageNotes: z.string().optional(),
  keywords: z.array(z.string()).default([]), page: z.string().optional(),
})) });
export type CatalogTool = z.output<typeof securedCatalog>['tools'][number];

/** Whether a file Studio serves is there yet, such as an editor page that downloads with its module. */
export async function fileInstalled(path: string, fetcher: typeof fetch = fetch) {
  try { return (await fetcher(path, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' })).ok; }
  catch { return false; }
}

export function createApi(fetcher: typeof fetch) {
  const request = (path: string, input: RequestInit = {}) => fetcher(path, { ...input, credentials: 'same-origin' });
  const post = (path: string, input: unknown) => request(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  });
  const call = async (path: string, input: { id: string; input: unknown; approval?: string }) => {
    const response = await post(path, input);
    const reply = outcome.safeParse(await readReply(response));
    if (reply.success) return reply.data;
    throw unusableReply(response);
  };
  return {
    request,
    async toolCatalog(signal: AbortSignal) {
      const response = await request('/api/tools/catalog', { signal });
      const body = await readReply(response, signal);
      const catalog = securedCatalog.safeParse(body);
      if (response.ok && catalog.success) return catalog.data;
      throw (response.ok ? undefined : studioResponseFailure(body)) ?? unusableReply(response);
    },
    assetUrl,
    async assetData(id: string) {
      const response = await fetcher(assetUrl(id));
      if (!response.ok) throw new Error('The library image is unavailable.');
      const blob = await response.blob();
      if (!rasterMime.safeParse(blob.type).success) throw new Error('The library file is not an image.');
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('The library image could not be read.'));
        reader.readAsDataURL(blob);
      });
    },
    invoke: (id: string, input: unknown, approval?: string) => call('/api/tools/call', { id, input, approval }),
    agent: (id: string, input: unknown) => call('/api/tools/agent', { id, input }),
    editors: editorCalls(request),
    async stage(file: File, options: { kind?: 'font' } = {}) {
      const path = options.kind === 'font' ? '/api/uploads/font' : '/api/uploads?' + new URLSearchParams({ name: file.name });
      if (options.kind !== 'font' && file.size > maxMediaBytes && isVideoFile(file)) throw new Error(mediaLimitMessage(maxMediaBytes));
      return readStagedUpload(await request(path, { method: 'POST', body: file }));
    },
  };
}
export type StudioApi = ReturnType<typeof createApi>;

function isVideoFile(file: File) {
  return file.type.startsWith('video/') || (!file.type && /\.(mp4|mov|webm)$/iu.test(file.name));
}

/** What an open editor page tells the server, and the document bytes it exchanges with it. */
function editorCalls(request: (path: string, options: RequestInit) => Promise<Response>) {
  const send = async (path: string, options: RequestInit) => {
    const response = await request(path, { method: 'POST', ...options });
    if (!response.ok) throw new Error('The editor could not reach Studio.');
  };
  return {
    connect: (connection: EditorConnection) => send(editorConnectionPath, { headers: { 'content-type': 'application/json' }, body: JSON.stringify(connection) }),
    async read(transfer: string) {
      const response = await request(editorTransferPath + transfer, {});
      if (!response.ok) throw new Error('The document could not be read from Studio.');
      return new Uint8Array(await response.arrayBuffer());
    },
    write: (transfer: string, bytes: Uint8Array) => send(editorTransferPath + transfer, { body: new Uint8Array(bytes) }),
  };
}

/** A tool route's body, or `undefined` when it cannot be read as JSON. An aborted read still rejects. */
async function readReply(response: Response, signal?: AbortSignal): Promise<unknown> {
  return response.json().catch(() => {
    signal?.throwIfAborted();
    return undefined;
  });
}

/** The server replied, but not with anything a tool route's caller can use. */
function unusableReply(response: Response) {
  if (!response.ok) return Object.assign(
    new Error(`The tool request failed (HTTP ${response.status}).`),
    { code: 'tool_http_error', status: response.status },
  );
  return Object.assign(new Error('Studio received an invalid reply from the local server.'), { code: 'tool_invalid_response' });
}

/** True when the server answered but its reply was no use, as opposed to no reply at all. */
export function isUnusableReply(error: unknown): error is Error & { code: 'tool_http_error' | 'tool_invalid_response' } {
  return error instanceof Error && 'code' in error && (error.code === 'tool_http_error' || error.code === 'tool_invalid_response');
}

async function readStagedUpload(response: Response) {
  const value: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw studioResponseFailure(value) ?? Object.assign(
    new Error(`The upload request failed (HTTP ${response.status}). Try uploading again.`),
    { code: 'upload_http_error', status: response.status },
  );
  const staged = z.object({ uploadId: z.uuid() }).safeParse(value);
  if (!staged.success) throw Object.assign(
    new Error('Studio could not confirm the upload. Try uploading again.'),
    { code: 'upload_invalid_response' },
  );
  return staged.data;
}

export function studioResponseFailure(value: unknown) {
  const refusal = failure.safeParse(value).data;
  if (!refusal) return undefined;
  const message = refusal.message + (refusal.errorId ? ' (' + refusal.errorId + ')' : '');
  return Object.assign(new Error(message), { code: refusal.code, errorId: refusal.errorId });
}

export function assetUrl(id: string) { return '/api/assets/' + encodeURIComponent(id); }
/** The server's card picture of a file the browser cannot draw itself (PSD); 404 when the file holds none. */
export function assetPreviewUrl(id: string) { return '/api/asset-previews/' + encodeURIComponent(id); }

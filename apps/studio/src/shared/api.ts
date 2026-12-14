import { outcome, rasterMime } from '@sanaa/contracts';
import { z } from 'zod';

/** `studio.navigate` results and the server's navigation state. The route is checked against the active registry where it is used. */
export const navigation = z.object({ route: z.string(), version: z.number() });
export const navigationState = navigation.extend({ registryRevision: z.number().int().nonnegative() });
export const securedCatalog = z.array(z.object({ id: z.string(), description: z.string(), inputSchema: z.unknown(), risk: z.string() }));

export function createApi(fetcher: typeof fetch) {
  const request = (path: string, input: RequestInit = {}) => fetcher(path, { ...input, credentials: 'same-origin' });
  const post = (path: string, input: unknown) => request(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  });
  const call = async (path: string, input: { id: string; input: unknown; approval?: string }) => {
    const response = await post(path, input);
    return outcome.parse(await response.json());
  };
  return {
    request,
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
    async stage(file: File, options: { kind?: 'font' } = {}) {
      const path = options.kind === 'font' ? '/api/uploads/font' : '/api/uploads?' + new URLSearchParams({ name: file.name });
      const response = await request(path, { method: 'POST', body: file });
      const text = await response.text();
      let value: unknown;
      if (text) {
        try { value = JSON.parse(text); } catch { value = undefined; }
      }
      if (!response.ok) {
        const failure = outcome.safeParse(value).data;
        if (failure && !failure.ok) {
          const message = failure.message + (failure.errorId ? ' (' + failure.errorId + ')' : '');
          throw Object.assign(new Error(message), { code: failure.code, errorId: failure.errorId });
        }
        throw new Error('This file could not be staged. Check its format and size.');
      }
      const staged = z.object({ uploadId: z.uuid() }).safeParse(value);
      if (!staged.success) throw new Error('The upload response was not understood.');
      return staged.data;
    },
  };
}
export type StudioApi = ReturnType<typeof createApi>;

function assetUrl(id: string) { return '/api/assets/' + encodeURIComponent(id); }

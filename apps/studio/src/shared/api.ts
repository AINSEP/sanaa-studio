import { outcome } from '@sanaa/contracts';
import { z } from 'zod';

const session = z.object({ token: z.string().min(32) });
export const pages = ['/library', '/canvas', '/video', '/brand', '/fonts'] as const;
export const route = z.enum(pages);
export type Route = z.output<typeof route>;
export const navigation = z.object({ route, version: z.number() });
export const securedCatalog = z.array(z.object({ id: z.string(), description: z.string(), inputSchema: z.unknown(), risk: z.string() }));

export function createApi(fetcher: typeof fetch) {
  let signer: Promise<string> | undefined;
  const token = () => signer ??= fetcher('/api/session', { headers: { 'x-sanaa-session': 'studio' } })
    .then(response => response.json()).then(raw => session.parse(raw).token).catch(error => { signer = undefined; throw error; });
  const request = async (path: string, input: RequestInit = {}) => {
    const headers = new Headers(input.headers);
    headers.set('x-sanaa-owner', await token());
    return fetcher(path, { ...input, headers });
  };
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
      if (!blob.type.startsWith('image/')) throw new Error('The library file is not an image.');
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
      const path = options.kind === 'font' ? '/api/uploads/font' : '/api/uploads';
      const response = await request(path, { method: 'POST', body: file });
      const value = await response.json();
      if (!response.ok) throw new Error('This file could not be staged. Check its format and size.');
      return z.object({ uploadId: z.uuid() }).parse(value);
    },
  };
}
export type StudioApi = ReturnType<typeof createApi>;

function assetUrl(id: string) { return '/api/assets/' + encodeURIComponent(id); }

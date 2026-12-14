export const studioOrigin = 'sanaa://studio';

export function studioUrl(input: string) {
  let target: URL;
  try {
    target = new URL(input);
  } catch {
    return undefined;
  }
  if (target.protocol !== 'sanaa:' || target.hostname !== 'studio' || target.username || target.password || target.port) return undefined;
  return target;
}

export async function proxyStudio(required: { request: Request; address: string; cookie: string }) {
  const { request, address, cookie } = required;
  const parsed = studioUrl(request.url);
  if (!parsed || ['/mcp', '/api/owner/pair'].includes(parsed.pathname)) return new Response(null, { status: 404 });
  const inbound = request.headers.get('origin');
  if (inbound !== null && inbound !== studioOrigin) return new Response(null, { status: 403 });
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin' && site !== 'none') return new Response(null, { status: 403 });
  const url = new URL(address);
  url.pathname = parsed.pathname;
  url.search = parsed.search;
  const headers = relayHeaders(request.headers, { address, cookie });
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body;
  const options: RequestInit & { duplex: 'half' } = { method: request.method, headers, body,
    signal: request.signal, redirect: 'error', duplex: 'half' };
  return fetch(url, options);
}

function relayHeaders(inbound: Headers, { address, cookie }: { address: string; cookie: string }) {
  const forward = ['content-type', 'content-length', 'range', 'accept'];
  const headers = new Headers({ origin: address, cookie });
  for (const name of forward) {
    const value = inbound.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

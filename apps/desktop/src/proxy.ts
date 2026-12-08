export const studioOrigin = 'sanaa://studio';

export function studioUrl(input: string) {
  const target = new URL(input);
  if (target.protocol !== 'sanaa:' || target.hostname !== 'studio' || target.username || target.password || target.port) return undefined;
  return target;
}

export async function proxyStudio(required: { request: Request; address: string }) {
  const { request, address } = required;
  const parsed = studioUrl(request.url);
  if (!parsed || parsed.pathname === '/mcp') return new Response(null, { status: 404 });
  const inbound = request.headers.get('origin');
  if (inbound && inbound !== studioOrigin && inbound !== 'null') return new Response(null, { status: 403 });
  const url = new URL(address);
  url.pathname = parsed.pathname;
  url.search = parsed.search;
  const headers = relayHeaders(request.headers, address);
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body;
  const options: RequestInit & { duplex: 'half' } = { method: request.method, headers, body,
    signal: request.signal, redirect: 'error', duplex: 'half' };
  return fetch(url, options);
}

function relayHeaders(inbound: Headers, address: string) {
  const forward = ['x-sanaa-session', 'x-sanaa-owner', 'content-type', 'content-length', 'range', 'accept'];
  const headers = new Headers({ origin: address });
  for (const name of forward) {
    const value = inbound.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

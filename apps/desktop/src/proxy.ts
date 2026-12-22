import { handleProtocolProxyRequest, isProtocolSchemeUrl, type ProtocolProxyPolicy } from '@jini-ai/desktop-host';
import { createElectronProtocolHandlerPort, type ElectronProtocolLike } from '@jini-ai/desktop-host/electron';

const origin = { scheme: 'sanaa', authority: 'studio' };
export const studioOrigin = 'sanaa://studio';

export function studioUrl(input: string) {
  return isProtocolSchemeUrl(input, origin) ? new URL(input) : undefined;
}

type StudioTarget = { address: string; cookie: string };

const fetchStudio: typeof fetch = (input, options) => fetch(input, { ...options, referrer: '' });

export function createStudioProtocol(electronProtocol: ElectronProtocolLike) {
  const port = createElectronProtocolHandlerPort({ electronProtocol }, { fetch: fetchStudio });
  return {
    registerPrivileges: () => port.registerPrivileges({
      scheme: origin.scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    }),
    install: ({ address, cookie, report }: StudioTarget & { report(error: unknown): void }) => port.installHandler({
      ...origin, targetBaseUrl: address, policy: studioPolicy({ address, cookie }, report),
    }),
  };
}

export function proxyStudio({ request, address, cookie }: StudioTarget & { request: Request }) {
  return handleProtocolProxyRequest({ request, targetBaseUrl: address }, {
    nativeFetch: fetchStudio, policy: { ...studioPolicy({ address, cookie }), origin },
  });
}

function studioPolicy({ address, cookie }: StudioTarget, report?: (error: unknown) => void): Omit<ProtocolProxyPolicy, 'origin'> {
  return {
    refuse: ({ request, url }) => refuseStudioRequest(request, url),
    forwardHeaders: [],
    injectHeaders: ({ request }) => {
      const headers = new Headers({ origin: address, cookie });
      for (const name of ['content-type', 'content-length', 'range', 'accept']) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
      }
      return headers;
    },
    rejectRedirects: true,
    badGateway: ({ error }) => {
      report?.(error);
      return new Response('Studio could not load this resource.', { status: 502 });
    },
  };
}

const serverOnly = ['/mcp', '/api/owner/pair'];

/** Compare one canonical spelling: slashes, dot segments, percent-encoding and letter case all folded. */
function isServerOnly(pathname: string) {
  const resolved = new URL('http://studio' + pathname).pathname;
  const decoded = resolved.replace(/%[0-9a-f]{2}/gi, code => String.fromCharCode(Number.parseInt(code.slice(1), 16)));
  const path = decoded.toLowerCase().replaceAll('\\', '/').replace(/\/+/g, '/').replace(/\/$/, '');
  return serverOnly.some(blocked => path === blocked || path.startsWith(blocked + '/'));
}

function refuseStudioRequest(request: Request, url: URL) {
  if (isServerOnly(url.pathname)) return new Response(null, { status: 404 });
  const inbound = request.headers.get('origin');
  if (inbound !== null && inbound !== studioOrigin) return new Response(null, { status: 403 });
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin' && site !== 'none') return new Response(null, { status: 403 });
  return undefined;
}

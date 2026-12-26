import type { IncomingMessage } from 'node:http';
import { timingSafeTokenMatch } from '@jini-ai/http-kit';
import { decideLocalAccess, type LocalAccessSecretStore } from '@jini-ai/http-kit/local-access';
import type { AccessCredentials, LocalAccessPolicy } from '../../ports/local-access.js';

export function sameSecret(supplied: string | undefined, expected: string): boolean {
  return !!supplied && timingSafeTokenMatch({ presented: supplied, expected });
}

function openPolicy(origin: string, credentials?: AccessCredentials) {
  return { mode: 'open', origin, strictBearer: true, rejectDuplicateHeaders: true,
    shellCookieName: credentials?.shell.name,
    secret: { token: () => credentials?.bearer ?? '', cookie: () => '', shellToken: () => credentials?.shell.secret.token() ?? '' },
  } as const;
}

/**
 * A link on another site opening a Studio page in its own tab. Jini refuses every foreign `Sec-Fetch-Site`, so only
 * this case sets that header aside; Host and Origin are still checked, and frames, fetches and non-page routes are not.
 */
function isPageVisit(req: IncomingMessage, origin: string, isPage: (path: string) => boolean) {
  const only = (name: string) => req.headersDistinct[name]?.length === 1 ? req.headersDistinct[name][0] : undefined;
  if (req.method !== 'GET' || req.headers.origin !== undefined) return false;
  if (only('sec-fetch-mode') !== 'navigate' || only('sec-fetch-dest') !== 'document') return false;
  if (!['cross-site', 'same-site'].includes(only('sec-fetch-site') ?? '')) return false;
  const path = URL.parse(req.url ?? '/', origin)?.pathname;
  return path !== undefined && isPage(path);
}

function withoutFetchSite(raw: readonly string[]) {
  return raw.filter((_, index) => raw[index - (index % 2)]!.toLowerCase() !== 'sec-fetch-site');
}

export const localAccessPolicy: LocalAccessPolicy = {
  trustedSite(req, { address, isPage, credentials }) {
    const rawHeaders = isPageVisit(req, address, isPage) ? withoutFetchSite(req.rawHeaders) : req.rawHeaders;
    return decideLocalAccess({ method: 'GET', rawHeaders, peerAddress: req.socket.remoteAddress }, openPolicy(address, credentials));
  },
  acceptsJson(req, origin, credentials) {
    return decideLocalAccess({ method: 'POST', rawHeaders: req.rawHeaders, peerAddress: req.socket.remoteAddress }, openPolicy(origin, credentials)).ok;
  },
  acceptsShell(req, origin, shell) {
    return decideLocalAccess({ method: 'GET', rawHeaders: req.rawHeaders }, {
      origin, credential: 'shell-cookie', shellCookieName: shell.name, secret: shell.secret,
    }).ok;
  },
  acceptsBearer(req, origin, token) {
    // Node exposes the first Authorization field to the existing MCP credential routes.
    const rawHeaders = ['Host', new URL(origin).host];
    if (req.headers.authorization !== undefined) rawHeaders.push('Authorization', req.headers.authorization);
    const secret: LocalAccessSecretStore = { token: () => token, cookie: () => '' };
    return decideLocalAccess({ method: 'GET', rawHeaders }, {
      origin, credential: 'mcp-bearer', strictBearer: true, secret,
    }).ok;
  },
};

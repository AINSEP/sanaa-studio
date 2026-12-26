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
  if (!isPageNavigation(req) || !['cross-site', 'same-site'].includes(header(req, 'sec-fetch-site') ?? '')) return false;
  const path = URL.parse(req.url ?? '/', origin)?.pathname;
  return path !== undefined && isPage(path);
}

function header(req: IncomingMessage, name: string) {
  const values = req.headersDistinct[name];
  return values?.length === 1 ? values[0] : undefined;
}

function isPageNavigation(req: IncomingMessage) {
  return req.method === 'GET' && req.headers.origin === undefined
    && header(req, 'sec-fetch-mode') === 'navigate' && header(req, 'sec-fetch-dest') === 'document';
}

function withoutFetchSite(raw: readonly string[]) {
  return raw.filter((_, index) => raw[index - (index % 2)]!.toLowerCase() !== 'sec-fetch-site');
}

export const localAccessPolicy: LocalAccessPolicy = {
  trustedSite(req, { address, isPage, credentials }) {
    const rawHeaders = isPageVisit(req, address, isPage) ? withoutFetchSite(req.rawHeaders) : req.rawHeaders;
    return decideLocalAccess({ method: 'GET', rawHeaders, peerAddress: req.socket.remoteAddress }, openPolicy(address, credentials));
  },
  mayStartOwnerSession(req, origin) {
    // `Sec-Fetch-User` is not required: script reloads leave it out, and so does Safari.
    if (!isPageNavigation(req) || req.headers.authorization !== undefined) return false;
    if (!['none', 'same-origin', 'same-site', 'cross-site'].includes(header(req, 'sec-fetch-site') ?? '')) return false;
    // Use Jini's anonymous admission without a fallback credential to require direct loopback.
    return decideLocalAccess({ method: 'GET', rawHeaders: withoutFetchSite(req.rawHeaders),
      peerAddress: req.socket.remoteAddress }, openPolicy(origin)).ok;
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

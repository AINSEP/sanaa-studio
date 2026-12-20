import { timingSafeTokenMatch } from '@jini-ai/http-kit';
import { decideLocalAccess, type LocalAccessSecretStore } from '@jini-ai/http-kit/local-access';
import type { LocalAccessPolicy } from '../../ports/local-access.js';

export function sameSecret(supplied: string | undefined, expected: string): boolean {
  return !!supplied && timingSafeTokenMatch({ presented: supplied, expected });
}

const openPolicy = { mode: 'open', secret: { token: () => '', cookie: () => '' } } as const;

export const localAccessPolicy: LocalAccessPolicy = {
  trustedSite(req, origin) {
    return decideLocalAccess({ method: 'GET', rawHeaders: req.rawHeaders }, { ...openPolicy, origin }).ok;
  },
  acceptsJson(req, origin) {
    return decideLocalAccess({ method: 'POST', rawHeaders: req.rawHeaders }, { ...openPolicy, origin }).ok;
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

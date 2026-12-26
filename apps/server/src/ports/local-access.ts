import type { IncomingMessage } from 'node:http';

type ShellCredential = {
  name: string;
  secret: { token(): string; cookie(): string };
};

export type AccessCredentials = { shell: ShellCredential; bearer?: string };
export type SiteAccess = { ok: true } | { ok: false; status: number; code: string; message: string };

export type LocalAccessPolicy = {
  /** `isPage` names the paths that only show a Studio page, the one thing another site may link to. */
  trustedSite(req: IncomingMessage, options: { address: string; isPage(path: string): boolean; credentials: AccessCredentials }): SiteAccess;
  mayStartOwnerSession(req: IncomingMessage, address: string): boolean;
  acceptsJson(req: IncomingMessage, address: string, credentials?: AccessCredentials): boolean;
  acceptsShell(req: IncomingMessage, address: string, shell: ShellCredential): boolean;
  acceptsBearer(req: IncomingMessage, address: string, token: string): boolean;
};

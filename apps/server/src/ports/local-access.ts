import type { IncomingMessage } from 'node:http';

export type ShellCredential = {
  name: string;
  secret: { token(): string; cookie(): string };
};

export type LocalAccessPolicy = {
  /** `isPage` names the paths that only show a Studio page, the one thing another site may link to. */
  trustedSite(req: IncomingMessage, address: string, isPage: (path: string) => boolean): boolean;
  acceptsJson(req: IncomingMessage, address: string): boolean;
  acceptsShell(req: IncomingMessage, address: string, shell: ShellCredential): boolean;
  acceptsBearer(req: IncomingMessage, address: string, token: string): boolean;
};

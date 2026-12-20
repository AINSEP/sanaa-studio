import type { IncomingMessage } from 'node:http';

export type ShellCredential = {
  name: string;
  secret: { token(): string; cookie(): string };
};

export type LocalAccessPolicy = {
  trustedSite(req: IncomingMessage, address: string): boolean;
  acceptsJson(req: IncomingMessage, address: string): boolean;
  acceptsShell(req: IncomingMessage, address: string, shell: ShellCredential): boolean;
  acceptsBearer(req: IncomingMessage, address: string, token: string): boolean;
};

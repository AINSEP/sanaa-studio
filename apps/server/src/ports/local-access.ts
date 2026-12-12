import type { IncomingMessage } from 'node:http';

export type LocalAccessPolicy = {
  trustedSite(req: IncomingMessage, address: string): boolean;
  acceptsJson(req: IncomingMessage): boolean;
};

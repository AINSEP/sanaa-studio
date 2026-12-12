import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { LocalAccessPolicy } from '../ports/local-access.js';

export function sameSecret(supplied: string | undefined, expected: string) {
  if (!supplied) return false;
  const candidate = Buffer.from(supplied);
  const reference = Buffer.from(expected);
  return candidate.length === reference.length && timingSafeEqual(candidate, reference);
}

export function trustedSite(req: IncomingMessage, address: string) {
  const { host, origin, 'sec-fetch-site': site } = req.headersDistinct;
  if (host?.length !== 1 || host[0] !== new URL(address).host) return false;
  if (origin && (origin.length !== 1 || origin[0] !== address)) return false;
  return site === undefined || (site.length === 1 && trustedFetchSite(site[0]));
}

function trustedFetchSite(site: string | undefined) {
  return site === 'same-origin' || site === 'none';
}

export const localAccessPolicy: LocalAccessPolicy = {
  trustedSite,
  acceptsJson(req) {
    const values = req.headersDistinct['content-type'];
    return values?.length === 1 && values[0]?.split(';', 1)[0]?.trim().toLowerCase() === 'application/json';
  },
};

import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export function sameSecret(supplied: string | undefined, expected: string) {
  if (!supplied) return false;
  const candidate = Buffer.from(supplied);
  const reference = Buffer.from(expected);
  return candidate.length === reference.length && timingSafeEqual(candidate, reference);
}
export function trustedSite(req: IncomingMessage, address: string) {
  if (req.headers.host !== new URL(address).host) return false;
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  return (!origin || origin === address) && (!site || site === 'same-origin' || site === 'none');
}
export function ownerAuthorized(req: IncomingMessage, ownerToken: string) {
  const token = req.headers['x-sanaa-owner'];
  return typeof token === 'string' && sameSecret(token, ownerToken);
}

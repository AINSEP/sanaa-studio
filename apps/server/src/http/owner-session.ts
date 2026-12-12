import { randomBytes } from 'node:crypto';
import { sameSecret } from './access.js';

export const ownerPairPath = '/api/owner/pair';
const cookiePrefix = 'sanaa_owner=';
const codeLifetimeMs = 120_000;
const secret = () => randomBytes(32).toString('hex');

export function createOwnerSession(now: () => number = Date.now) {
  const cookie = cookiePrefix + secret();
  let pending: { code: string; expiresAt: number } | undefined;
  return {
    pairingLink(address: string) {
      pending = { code: secret(), expiresAt: now() + codeLifetimeMs };
      const link = new URL(ownerPairPath, address);
      link.searchParams.set('code', pending.code);
      return link.href;
    },
    redeem(code: string | undefined) {
      if (!pending || pending.expiresAt <= now() || !sameSecret(code, pending.code)) return undefined;
      pending = undefined;
      return setCookie();
    },
    setCookie,
    desktopCookie: () => cookie,
    accepts(header: string | undefined) {
      const matches = header?.split(';').map(part => part.trim()).filter(part => part.startsWith(cookiePrefix));
      return matches?.length === 1 && sameSecret(matches[0], cookie);
    },
  };

  function setCookie() { return cookie + '; HttpOnly; SameSite=Strict; Path=/'; }
}

export type OwnerSession = ReturnType<typeof createOwnerSession>;

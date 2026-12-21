import { randomBytes } from 'node:crypto';
import { sameSecret } from './access.js';

export const ownerPairPath = '/api/owner/pair';
const cookieName = 'sanaa_owner';
const codeLifetimeMs = 120_000;
const secret = () => randomBytes(32).toString('hex');

export function createOwnerSession(now: () => number = Date.now) {
  const token = secret();
  const cookie = cookieName + '=' + token;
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
    credential: { name: cookieName, secret: { token: () => token, cookie: setCookie } },
  };

  function setCookie() { return cookie + '; HttpOnly; SameSite=Strict; Path=/'; }
}

export type OwnerSession = ReturnType<typeof createOwnerSession>;

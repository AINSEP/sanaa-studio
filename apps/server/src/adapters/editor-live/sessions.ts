import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createFrontendSessionRegistry, type FrontendSessionRegistry } from '@jini-ai/daemon';
import { frontendSessionRoutes } from '@jini-ai/daemon/http';
import type { ServerRoute } from '@jini-ai/core/contracts/server';

/**
 * Jini's frontend session registry and its two routes (the page's event stream and its answers), mounted on Studio's
 * router. The router has already refused untrusted sites and callers without owner access before these run, so the
 * routes' own origin check has nothing left to decide.
 */
export type PageSessions = {
  routes: readonly ServerRoute[];
  /** Run one capability on the page holding `bindToken`; `undefined` when that page is gone. */
  invoke(bindToken: string, call: PageCall): Promise<{ output: unknown } | undefined>;
};
type PageCall = { capabilityId: string; input: Record<string, unknown>; signal: AbortSignal };

export function createPageSessions(report: (error: unknown, step: string) => string): PageSessions {
  const registry: FrontendSessionRegistry = createFrontendSessionRegistry({});
  const routes = frontendSessionRoutes({
    deps: { registry, setTimer: ({ callback, delayMs }) => timer(setTimeout(callback, delayMs)) },
    host: {
      context: { originPolicy: { isSameOrigin: () => true } },
      reportInternalError: ({ report: incident, message }) => ({ code: 'INTERNAL_ERROR', message, requestId: report(incident.error, 'Editor page connection') }),
      scheduler: {
        every: ({ callback, intervalMs }) => setInterval(callback, intervalMs),
        cancel: ({ handle }) => clearInterval(handle as NodeJS.Timeout),
      },
      timingSafeEqual: ({ left, right }) => timingSafeEqual(left, right),
      jsonBodyMaxBytes: 1024 * 1024,
    },
  });
  return {
    routes,
    async invoke(bindToken, call) {
      const runId = randomUUID();
      let release: () => void;
      try { release = registry.bindRunByToken({ runId, bindToken }); }
      catch { return undefined; }
      try { return { output: await registry.invoke({ runId, capabilityId: call.capabilityId, input: call.input }, { signal: call.signal }) }; }
      finally { release(); }
    },
  };
}
function timer(handle: NodeJS.Timeout) { return { cancel: () => clearTimeout(handle) }; }

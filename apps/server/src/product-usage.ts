import { builtinRoutes, type ModuleDefinition } from '@sanaa/contracts';
import { z } from 'zod';
import type { LocalTrace } from '@sanaa/trace-sqlite';

/** SQLite groups by label and discards properties. Only Studio identifiers belong in labels. */
export function bindProductUsage(port: LocalTrace['productAnalytics'], catalog: readonly ModuleDefinition[]) {
  const screens = new Map(builtinScreens);
  for (const { manifest } of catalog) {
    for (const route of manifest.routes) screens.set(route.path, 'module.' + route.path.split('/').slice(2).join('.').replaceAll('-', '_'));
  }
  function count(name: string) {
    try {
      void port?.capture({ name, userId: 'anonymous' })?.catch(() => {});
    } catch {
      // Diagnostics must never change the outcome of the action.
    }
  }
  return {
    views(batch: unknown) {
      if (!Array.isArray(batch)) return;
      for (const event of batch) {
        const view = readyView.safeParse(event);
        if (!view.success) continue;
        const { name, attributes } = view.data.input;
        const screen = screens.get(name);
        if (screen && attributes.page === name) count('screen_opened.' + screen);
      }
    },
    started: () => count('app_started'),
    installed: (moduleId: string) => count('module_installed.' + moduleId.replaceAll('-', '_')),
    activity({ tool, state }: { tool: string; state: string }) {
      if (tool === 'chat.send' && state === 'completed') count('chat_turn_sent');
    },
  };
}

// The browser already sends one completed view per navigation. Only fixed Studio patterns qualify.
const builtinScreens = new Map<string, string>(builtinRoutes.map(({ path }) => [path, path.slice(1).replaceAll('-', '_')]));
builtinScreens.set('/canvas/:slug', 'canvas');
builtinScreens.set('/modules/:module/:page', 'module');

const readyView = z.strictObject({
  type: z.literal('finished'),
  input: z.strictObject({ kind: z.literal('view'), name: z.string(), attributes: z.strictObject({ page: z.string() }) }),
  outcome: z.strictObject({ outcome: z.literal('ready'), failed: z.literal(false) }),
  timing: z.strictObject({ startedAt: z.number(), durationMs: z.number() }),
});

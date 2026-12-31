import type { LocalTrace } from '@sanaa/trace-sqlite';

/** SQLite groups by label and discards properties. Only Studio identifiers belong in labels. */
export function bindProductUsage(port: LocalTrace['productAnalytics']) {
  function count(name: string) {
    try {
      void port?.capture({ name, userId: 'anonymous' })?.catch(() => {});
    } catch {
      // Diagnostics must never change the outcome of the action.
    }
  }
  return {
    started: () => count('app_started'),
    installed: (moduleId: string) => count('module_installed.' + moduleId.replaceAll('-', '_')),
    activity({ tool, state }: { tool: string; state: string }) {
      if (tool === 'chat.send' && state === 'completed') count('chat_turn_sent');
    },
  };
}

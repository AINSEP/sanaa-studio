import { canvasShortcuts, canvasShortcutTools } from '@sanaa/contracts';

export const paletteToolId = 'studio.command_palette.open';
export const workspaceNavigationToolId = 'studio.navigate';
export const shellNavigationToolId = 'studio.shell.navigate';

const openPalette = { key: 'k', alt: false, toolId: paletteToolId } as const;
export const globalShortcuts = [
  openPalette,
  { key: 'l', code: 'KeyL', alt: true, toolId: workspaceNavigationToolId, route: '/library' },
  { key: 'b', code: 'KeyB', alt: true, toolId: workspaceNavigationToolId, route: '/brand' },
  { key: 'f', code: 'KeyF', alt: true, toolId: workspaceNavigationToolId, route: '/fonts' },
] as const;

type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'defaultPrevented' | 'isComposing'>;

export function matchGlobalShortcut(event: ShortcutEvent) {
  if (event.defaultPrevented || event.isComposing || event.shiftKey || (!event.ctrlKey && !event.metaKey)) return;
  const key = event.key.toLowerCase();
  return globalShortcuts.find(binding => binding.alt === event.altKey && matchesKey(binding, { key, code: event.code }));
}

function matchesKey(binding: { key: string; code?: string }, event: { key: string; code: string }) {
  if (/^[a-z]$/u.test(event.key)) return binding.key === event.key;
  // Option can change the reported character on macOS.
  return binding.code === event.code;
}

export const canvasToolShortcuts = canvasShortcuts.map(binding => ({ ...binding, toolId: canvasShortcutTools[binding.action] }));

export function shortcutHints(match: { toolId: string; route?: string }) {
  if (match.route) return globalShortcuts.filter(binding => 'route' in binding && binding.route === match.route);
  return canvasToolShortcuts.filter(binding => binding.toolId === match.toolId);
}

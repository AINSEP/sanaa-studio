import type { RouteTable } from '@sanaa/contracts';
import type { CatalogTool } from '../shared/api.js';
import { shellNavigationToolId, workspaceNavigationToolId } from './shortcuts.js';

export const installToolId = 'media.ffmpeg.install';
type Command = { toolId: typeof installToolId } |
  { toolId: typeof workspaceNavigationToolId | typeof shellNavigationToolId; route: string };
export type PaletteEntry = { id: string; title: string; keywords: readonly string[]; page?: string; command: Command };

const ownerPages: Partial<Record<string, string>> = {
  asset: '/library', folder: '/library', library: '/library',
  canvas: '/canvas', excalidraw: '/canvas', konva: '/canvas', sketch: '/canvas',
  media: '/video', project: '/video', video: '/video', brand: '/brand', fonts: '/fonts',
  settings: '/settings', modules: '/modules', activity: '/activity', diagnostics: '/memory',
};
const titleKeys: Partial<Record<string, string>> = {
  'canvas.interaction.select_all': 'Select all',
  'canvas.interaction.set': 'Clear selection',
  'canvas.layers.nudge': 'Nudge layers',
  'canvas.layers.copy': 'Copy',
  'canvas.layers.paste': 'Paste',
  'canvas.layers.duplicate': 'Duplicate',
  'canvas.layers.delete': 'Delete layers',
  'canvas.history.undo': 'Undo canvas edit',
  'canvas.history.redo': 'Redo canvas edit',
  'media.ffmpeg.install': 'Install FFmpeg',
  'project.caption.generate': 'Write captions automatically',
};

function navigationCommand(table: RouteTable, route: string): Command {
  return { toolId: table.get(route)?.kind === 'shell' ? shellNavigationToolId : workspaceNavigationToolId, route };
}

function toolTitle(tool: CatalogTool, t: (key: string) => string) {
  const title = t(titleKeys[tool.id] ?? tool.id);
  if (title !== tool.id) return title;
  const words = tool.id.replace(/[._]/gu, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type Entries = { tools: readonly CatalogTool[]; table: RouteTable; canInstall: boolean; t(key: string): string };

function toolEntry(tool: CatalogTool, { table, canInstall, t }: Entries): PaletteEntry[] {
  const path = tool.page ?? builtInToolPage(tool.id);
  if (!path) return [];
  const match = table.match(path);
  if (!match) return [];
  const direct = tool.id === installToolId && canInstall;
  const route = tool.id === 'project.caption.generate' ? '/video?tab=project' : path;
  return [{
    id: tool.id, title: toolTitle(tool, t), keywords: [...tool.keywords, tool.id, tool.description],
    page: direct ? undefined : t(match.route.label),
    command: direct ? { toolId: installToolId } : navigationCommand(table, route),
  }];
}

function builtInToolPage(id: string) {
  if (id === 'brand.apply_to_canvas') return '/canvas';
  const namespace = id.split('.')[0]!;
  return Object.hasOwn(ownerPages, namespace) ? ownerPages[namespace] : undefined;
}

export function paletteEntries(options: Entries): PaletteEntry[] {
  const { table, tools, t } = options;
  const pages = table.routes.filter(route => table.match(route.path)).map(route => ({
    id: route.path, title: t(route.label), keywords: [route.path, t('Open page')], command: navigationCommand(table, route.path),
  }));
  return [...pages, ...tools.flatMap(tool => toolEntry(tool, options))];
}

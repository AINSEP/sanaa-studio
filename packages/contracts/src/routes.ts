import { z } from 'zod';
import { craftEditorPage } from './editors.js';

/** Studio route descriptors: pure, JSON-serializable data shared by the server, Studio and future module manifests. */
const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const maxPathLength = 512;
export const modulesPrefix = 'modules';
export const kebabId = z.string().max(64).regex(kebab);
export const routeKind = z.enum(['workspace', 'shell']);
export const routeParamKind = z.enum(['slug']);
export const sidebarGroup = z.enum(['workspace', 'modules', 'sections', 'monitor', 'preferences']);
/** Namespaced IDs look like `canvas.inspector` or `photo-tools.adjust`: a kebab owner, then kebab names. */
export const namespacedId = z.string().max(128).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/);
export const i18nKey = z.string().trim().min(1).max(80);
const icon = z.string().max(64).regex(kebab);
const order = z.number().int().min(0).max(10_000);
const staticPath = z.string().max(200).regex(/^(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/);
const paramFormats: Record<z.output<typeof routeParamKind>, RegExp> = { slug: /^[a-z0-9-]{1,240}$/ };

export const routeParam = z.object({ name: z.string().regex(/^[a-z][a-zA-Z0-9]{0,31}$/), kind: routeParamKind, optional: z.literal(true).optional() });
export const sidebarPlacement = z.object({ group: sidebarGroup, order, icon });
export const routeDescriptor = z.object({
  path: staticPath, kind: routeKind, label: i18nKey,
  params: z.array(routeParam).max(3).optional(), sidebar: sidebarPlacement.optional(), viewKey: namespacedId.optional(),
  /** This page is a tab of another page: its own address still works and redirects there. */
  tabOf: z.object({ path: staticPath, tab: kebabId }).optional(),
  /** The page is an embedded upstream editor instead of a Studio view. */
  editor: craftEditorPage.optional(),
}).superRefine((route, context) => {
  const segments = route.path.split('/').slice(1);
  if (segments[0] === modulesPrefix && segments.length !== 1 && segments.length !== 3) {
    context.addIssue({ code: 'custom', path: ['path'], message: 'Module routes are /modules/<module-id>/<page-id>.' });
  }
  const params = route.params ?? [];
  if (params.some((param, index) => !param.optional && params[index - 1]?.optional)) context.addIssue({ code: 'custom', path: ['params'], message: 'Optional parameters must come last.' });
  if (new Set(params.map(param => param.name)).size !== params.length) context.addIssue({ code: 'custom', path: ['params'], message: 'Parameter names must differ.' });
});
export type RouteDescriptor = z.output<typeof routeDescriptor>;

/** Contribution shapes a module manifest may declare. They stay plain JSON so a host loader can read them without running module code. */
export const sidebarEntry = z.strictObject({ path: staticPath, label: i18nKey, icon, group: sidebarGroup, order });
export const slotContribution = z.object({ slotId: namespacedId, id: namespacedId, order, viewKey: namespacedId, label: i18nKey.optional() });
export type SidebarEntry = z.output<typeof sidebarEntry>;
export type SlotContribution = z.output<typeof slotContribution>;

/** The sidebar a set of routes describes, in display order. */
function sidebarOf(routes: readonly RouteDescriptor[]): SidebarEntry[] {
  return routes.flatMap(route => route.sidebar ? [{ path: route.path, label: route.label, ...route.sidebar }] : [])
    .sort((a, b) => groupRank(a.group) - groupRank(b.group) || a.order - b.order || a.path.localeCompare(b.path));
}

export const registrySnapshot = z.strictObject({
  revision: z.number().int().nonnegative(), routes: z.array(routeDescriptor), sidebar: z.array(sidebarEntry),
  installed: z.array(kebabId), slots: z.array(slotContribution),
  // `routes` is the one source: a parsed snapshot's sidebar is always the one they describe.
}).transform(snapshot => ({ ...snapshot, sidebar: sidebarOf(snapshot.routes) }));
export type RegistrySnapshot = z.output<typeof registrySnapshot>;

/** Built-in pages. Shell routes (Chat, Modules, the sections, Settings and its tabs) are never agent-navigable. */
export const builtinRoutes = [
  { path: '/library', kind: 'workspace', label: 'Media', sidebar: { group: 'workspace', order: 10, icon: 'folder-image-line' } },
  { path: '/canvas', kind: 'workspace', label: 'Canvas', params: [{ name: 'slug', kind: 'slug', optional: true }],
    sidebar: { group: 'workspace', order: 20, icon: 'layout-masonry-line' } },
  { path: '/video', kind: 'workspace', label: 'Video', sidebar: { group: 'workspace', order: 30, icon: 'film-line' } },
  { path: '/brand', kind: 'workspace', label: 'Brand', sidebar: { group: 'workspace', order: 40, icon: 'palette-line' } },
  { path: '/fonts', kind: 'workspace', label: 'Fonts', tabOf: { path: '/brand', tab: 'fonts' } },
  { path: '/modules', kind: 'shell', label: 'Modules', sidebar: { group: 'modules', order: 0, icon: 'apps-2-add-line' } },
  { path: '/plugins', kind: 'shell', label: 'Plugins', sidebar: { group: 'sections', order: 10, icon: 'plug-line' } },
  { path: '/agent-plugins', kind: 'shell', label: 'Agent Plugins', sidebar: { group: 'sections', order: 20, icon: 'robot-2-line' } },
  { path: '/skills', kind: 'shell', label: 'Skills', sidebar: { group: 'sections', order: 30, icon: 'sparkling-line' } },
  { path: '/connectors', kind: 'shell', label: 'Connectors', sidebar: { group: 'sections', order: 40, icon: 'links-line' } },
  { path: '/secrets', kind: 'shell', label: 'Secrets', sidebar: { group: 'sections', order: 50, icon: 'key-2-line' } },
  { path: '/observability', kind: 'shell', label: 'Observability', sidebar: { group: 'monitor', order: 10, icon: 'line-chart-line' } },
  { path: '/chat', kind: 'shell', label: 'Chat' },
  { path: '/memory', kind: 'shell', label: 'Memory', tabOf: { path: '/settings', tab: 'memory' } },
  { path: '/activity', kind: 'shell', label: 'Activity', tabOf: { path: '/settings', tab: 'activity' } },
  { path: '/appearance', kind: 'shell', label: 'Appearance', tabOf: { path: '/settings', tab: 'appearance' } },
  { path: '/settings', kind: 'shell', label: 'Settings', sidebar: { group: 'preferences', order: 20, icon: 'settings-3-line' } },
] as const satisfies readonly z.input<typeof routeDescriptor>[];
export type BuiltinWorkspacePath = Extract<typeof builtinRoutes[number], { kind: 'workspace' }>['path'];
export type ModulePath = `/${typeof modulesPrefix}/${string}/${string}`;
export const fallbackPath = '/library' satisfies BuiltinWorkspacePath;

/** Split a Studio location into kebab segments, or return undefined when its syntax is invalid. `/` has no segments. */
export function parseStudioPath(path: string): readonly string[] | undefined {
  if (path === '/') return [];
  if (path.length > maxPathLength || !path.startsWith('/')) return undefined;
  const segments = path.slice(1).split('/');
  return segments.every(segment => /^[a-z0-9-]+$/.test(segment)) ? segments : undefined;
}
export function isModulePath(path: string): path is ModulePath {
  const segments = parseStudioPath(path);
  return segments?.[0] === modulesPrefix && segments.length >= 3 && kebab.test(segments[1]!) && kebab.test(segments[2]!);
}

export type RouteMatch = { route: RouteDescriptor; path: string; params: Readonly<Record<string, string>> };
export type RouteTable = ReturnType<typeof createRouteTable>;

/** Validate a set of descriptors and build the lookup. Duplicate paths, or a static path that a parameter could shadow, reject the whole set. */
export function createRouteTable(input: readonly z.input<typeof routeDescriptor>[]) {
  const routes = z.array(routeDescriptor).max(200).parse(input);
  assertDisjoint(routes);
  const byPath = new Map(routes.map(route => [route.path, route]));
  const sidebar = sidebarOf(routes);
  return {
    routes: routes as readonly RouteDescriptor[],
    sidebar: sidebar as readonly SidebarEntry[],
    workspace: routes.filter(route => route.kind === 'workspace') as readonly RouteDescriptor[],
    get: (path: string) => byPath.get(path),
    match(path: string): RouteMatch | undefined {
      const segments = parseStudioPath(path);
      if (!segments) return undefined;
      for (let size = segments.length; size > 0; size--) {
        const route = byPath.get('/' + segments.slice(0, size).join('/'));
        if (route) return bind({ route, path, values: segments.slice(size) });
      }
      return undefined;
    },
  };
}

function groupRank(group: z.output<typeof sidebarGroup>) { return sidebarGroup.options.indexOf(group); }

function bind(input: { route: RouteDescriptor; path: string; values: readonly string[] }): RouteMatch | undefined {
  const params = input.route.params ?? [];
  if (input.values.length > params.length) return undefined;
  const bound: Record<string, string> = {};
  for (const [index, param] of params.entries()) {
    const value = input.values[index];
    if (value === undefined) {
      if (!param.optional) return undefined;
      continue;
    }
    if (!paramFormats[param.kind].test(value)) return undefined;
    bound[param.name] = value;
  }
  return { route: input.route, path: input.path, params: bound };
}

function assertDisjoint(routes: readonly RouteDescriptor[]) {
  const paths = routes.map(route => route.path);
  if (new Set(paths).size !== paths.length) throw new Error('Duplicate route path in the registry.');
  for (const route of routes.filter(entry => entry.params?.length)) {
    if (paths.some(other => other.startsWith(route.path + '/'))) throw new Error('Route ' + route.path + ' parameters overlap another route.');
  }
}

/** "Library, Canvas or Video": the workspace labels an agent can open, for tool descriptions. */
export function workspaceList(table: RouteTable) {
  const labels = table.workspace.map(route => route.label);
  return labels.length > 1 ? labels.slice(0, -1).join(', ') + ' or ' + labels.at(-1) : labels.join('');
}

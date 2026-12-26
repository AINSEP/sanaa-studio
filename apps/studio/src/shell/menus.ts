import type { Asset } from '@sanaa/contracts';

/** Menu data and the rules of the menu row, free of React so they can be tested on their own. */
export type MenuItem = {
  id: string; label: string; run(): void; disabled?: boolean; checked?: boolean;
  /** Shown in full beside the label, which is the part that gives way when both do not fit. */
  detail?: string;
  /** An action on the open document hands the keyboard back to its editor. */
  focusEditor?: boolean;
};
/** What an editor page offers the Library menu. */
export type LibraryMenu = { busy: boolean; incomplete?: boolean; files: readonly Pick<Asset, 'id' | 'name' | 'createdAt'>[]; open(id: string): void; save(): void;
  /** Present where the editor's own New gives a document that Save to Library cannot take. */
  create?: { label: string; run(): void } };
export type MenuEntry = MenuItem | { id: string; separator: true } | { id: string; heading: string };
export type Menu = { id: string; label: string; items: readonly MenuEntry[] };
export type PageMenus = Partial<Record<'file' | 'edit', readonly MenuItem[]>>;
/** A file item with this ID is the page's import action, so the Library menu lists it too. */
export const importItemId = 'library.import';

type Translate = (key: string, vars?: Record<string, string | number>) => string;
export type MenuContext = {
  t: Translate;
  page: PageMenus;
  tabs: readonly MenuItem[];
  side: 'ai' | 'controls';
  hasControls: boolean;
  canBack: boolean;
  canForward: boolean;
  /** The navigation entries, in the bar's order. */
  places: readonly { path: string; label: string; current: boolean }[];
  /** Installed module pages. */
  modules: readonly { path: string; label: string; current: boolean }[];
  version: string;
  go(path: string): void;
  back(): void;
  forward(): void;
  show(side: 'ai' | 'controls'): void;
  find(): void;
};

const separator = (id: string): MenuEntry => ({ id, separator: true });
const link = (context: MenuContext, id: string, { label, path }: { label: string; path: string }): MenuItem =>
  ({ id, label: context.t(label), run: () => context.go(path) });
const placeItem = (context: MenuContext) => (place: MenuContext['places'][number]): MenuItem =>
  ({ ...link(context, place.path, place), checked: place.current });

const findItem = (context: MenuContext): MenuItem => ({ id: 'find', label: context.t('Find tools and commands'), run: context.find });
const historyItems = ({ t, back, forward, canBack, canForward }: MenuContext): MenuItem[] => [
  { id: 'back', label: t('Back'), run: back, disabled: !canBack },
  { id: 'forward', label: t('Forward'), run: forward, disabled: !canForward },
];
export const sideItem = ({ t, side, hasControls, show }: MenuContext, id: 'ai' | 'controls'): MenuItem =>
  ({ id, label: t(id === 'ai' ? 'AI' : 'Controls'), run: () => show(id), checked: side === id, disabled: id === 'controls' && !hasControls });

export function fileMenu(context: MenuContext): MenuEntry[] {
  const own = context.page.file ?? [];
  return [...own, ...own.length ? [separator('file-end')] : [], link(context, 'settings', { label: 'Settings…', path: '/settings' })];
}

export function editMenu({ t, page }: MenuContext): readonly MenuEntry[] {
  return page.edit?.length ? page.edit : [{ id: 'nothing', label: t('Nothing to edit here'), disabled: true, run: () => undefined }];
}

export function viewMenu(context: MenuContext): MenuEntry[] {
  return [...context.tabs, ...context.tabs.length ? [separator('view-tabs')] : [], sideItem(context, 'controls'), sideItem(context, 'ai')];
}

export function windowMenu(context: MenuContext): MenuEntry[] {
  return [...historyItems(context), separator('window-places'), ...context.places.map(placeItem(context))];
}

export function helpMenu(context: MenuContext): MenuEntry[] {
  return [
    findItem(context),
    link(context, 'activity', { label: 'Activity', path: '/settings?tab=activity' }),
    link(context, 'memory', { label: 'Memory', path: '/settings?tab=memory' }),
    { id: 'version', label: context.t('Version {version}', { version: context.version }), disabled: true, run: () => undefined },
  ];
}

export function mainMenus(context: MenuContext): Menu[] {
  const { t } = context;
  return [
    { id: 'file', label: t('File'), items: fileMenu(context) },
    { id: 'edit', label: t('Edit'), items: editMenu(context) },
    { id: 'view', label: t('View'), items: viewMenu(context) },
    { id: 'window', label: t('Window'), items: windowMenu(context) },
    { id: 'help', label: t('Help'), items: helpMenu(context) },
  ];
}

export function modulesMenu(context: MenuContext): MenuEntry[] {
  const own = context.modules.map(placeItem(context));
  return [...own, ...own.length ? [separator('modules-end')] : [], link(context, 'more-modules', { label: 'Get more modules', path: '/modules' })];
}

export function studioLibraryMenu(context: MenuContext): MenuEntry[] {
  const imports = context.page.file?.filter(item => item.id === importItemId) ?? [];
  return [link(context, 'open-library', { label: 'Open the Library', path: '/library' }), ...imports];
}

export function editorLibraryMenu(context: MenuContext, library: LibraryMenu | undefined): MenuEntry[] {
  if (!library) return studioLibraryMenu(context);
  const { t } = context;
  // The Library already orders all pages newest first, including its tie-breaker.
  const files: MenuEntry[] = library.files.map(file => ({
    id: 'file-' + file.id, label: file.name, disabled: library.busy, focusEditor: true, run: () => library.open(file.id),
    detail: new Date(file.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'medium' }),
  }));
  const none: MenuItem = { id: 'no-files', label: t('Nothing in the Library opens here'), disabled: true, run: () => undefined };
  return [
    ...library.create ? [{ id: 'new', label: t(library.create.label), disabled: library.busy, focusEditor: true, run: library.create.run }] : [],
    { id: 'save', label: t('Save to Library'), disabled: library.busy, focusEditor: true, run: library.save },
    separator('library-open'),
    { id: 'open-heading', heading: t('Open from Library') },
    ...library.incomplete ? [{ id: 'library-incomplete', heading: t('Studio could not read the complete Library list.') }] : [],
    ...files.length || library.incomplete ? files : [none],
  ];
}

export type SideButtonId = 'find' | 'modules' | 'library' | 'controls' | 'ai';

const group = (id: string, heading: string, items: readonly MenuEntry[]): MenuEntry[] =>
  [separator(id + '-start'), { id: id + '-heading', heading }, ...items.map(item => ({ ...item, id: id + '-' + item.id }))];

/** The More menu: whatever did not fit, and on editor pages (no menu bar) the way around Studio as well. */
export function moreMenu(context: MenuContext, { hidden, editor, library }: {
  hidden: readonly SideButtonId[]; editor: boolean; library: readonly MenuEntry[];
}): MenuEntry[] {
  const { t } = context;
  const has = (id: SideButtonId) => hidden.includes(id);
  const dropped = [
    ...has('modules') ? group('modules', t('Modules'), modulesMenu(context)) : [],
    ...has('library') ? group('library', t('Library'), library) : [],
    ...has('controls') ? [sideItem(context, 'controls')] : [],
    ...has('find') && !editor ? [findItem(context)] : [],
  ];
  if (!editor) return dropped;
  return [...historyItems(context), findItem(context), ...dropped,
    ...group('window', t('Window'), context.places.map(placeItem(context))),
    ...group('help', t('Help'), helpMenu(context).filter(item => item.id !== 'find'))];
}

/** How many buttons, from the front, move into More. The last one always stays; `more` is More's own width. */
export function fitItems(available: number, widths: readonly number[], more: number): number {
  let total = widths.reduce((sum, width) => sum + width, 0);
  if (total <= available) return 0;
  total += more;
  let dropped = 0;
  while (dropped < widths.length - 1 && total > available) total -= widths[dropped++]!;
  return dropped;
}

/** Left and right move along the menu bar; the keys that open a menu are reported as `'open'`. */
export function menubarKey(key: string, index: number, count: number): number | 'open' | undefined {
  if (key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowLeft') return (index + count - 1) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return key === 'ArrowDown' || key === 'ArrowUp' ? 'open' : undefined;
}

import { maxManifestBytes, maxPackageFontBytes, maxPackageFonts, maxThemeCssBytes } from '@jini-ai/theming';
import { validateLocalTheme } from './custom-package.js';

type FolderFile = Pick<File, 'name' | 'size' | 'webkitRelativePath' | 'text' | 'arrayBuffer'>;

export async function importThemeFolder(files: readonly FolderFile[]) {
  const root = folderRoot(files);
  const manifest = rootFile(files, root, 'manifest.json');
  const css = rootFile(files, root, 'theme.css');
  if (!manifest || !css) throw new Error('The folder needs manifest.json and theme.css.');
  if (manifest.size > maxManifestBytes || css.size > maxThemeCssBytes) throw new Error('The design system files are too large.');
  const checked = validateLocalTheme({ manifest: await readManifest(manifest), css: await css.text(), files: await readFonts(files, root) });
  if (!checked.ok) throw new Error(checked.error);
  return checked.value;
}

function folderRoot(files: readonly FolderFile[]) {
  const roots = new Set<string>();
  for (const file of files) {
    const path = file.webkitRelativePath;
    const slash = path ? path.indexOf('/') : -1;
    if (slash > 0) roots.add(path.slice(0, slash));
  }
  if (roots.size > 1) throw new Error('The folder needs manifest.json and theme.css.');
  return roots.size === 1 ? [...roots][0] : undefined;
}

function rootFile(files: readonly FolderFile[], root: string | undefined, name: string) {
  return files.find(file => relativeTo(file, root) === name);
}

function relativeTo(file: FolderFile, root: string | undefined) {
  const path = file.webkitRelativePath;
  if (!path) return file.name;
  if (root === undefined) return path;
  return path.startsWith(root + '/') ? path.slice(root.length + 1) : undefined;
}

async function readManifest(file: FolderFile): Promise<unknown> {
  try { return JSON.parse(await file.text()); }
  catch { throw new Error('manifest.json is not valid JSON.'); }
}

async function readFonts(files: readonly FolderFile[], root: string | undefined) {
  const fonts: FolderFile[] = [];
  for (const file of files) {
    if (!/\.woff2$/i.test(file.name)) continue;
    const location = fontLocation(file, root);
    if (location === 'misplaced') throw new Error('Place the WOFF2 files in the fonts folder.');
    if (location === 'root') fonts.push(file);
  }
  if (fonts.length > maxPackageFonts || fonts.some(file => file.size > maxPackageFontBytes)) throw new Error('Use up to eight WOFF2 files, at most 300 KB each.');
  const pairs = await Promise.all(fonts.map(async file => [
    'fonts/' + file.name, new Uint8Array(await file.arrayBuffer()),
  ] as const));
  if (new Set(pairs.map(([path]) => path)).size !== pairs.length) throw new Error('Every WOFF2 file needs a unique filename.');
  return Object.fromEntries(pairs);
}

function fontLocation(file: FolderFile, root: string | undefined): 'root' | 'misplaced' | 'ignore' {
  if (!file.webkitRelativePath) return 'root';
  const relative = relativeTo(file, root);
  if (relative === 'fonts/' + file.name) return 'root';
  if (relative !== undefined && !relative.includes('/')) return 'misplaced';
  return 'ignore';
}

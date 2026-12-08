import { maxManifestBytes, maxPackageFontBytes, maxPackageFonts, maxThemeCssBytes } from '@jini-ai/theming';
import { validateLocalTheme } from './custom-package.js';

type FolderFile = Pick<File, 'name' | 'size' | 'webkitRelativePath' | 'text' | 'arrayBuffer'>;

export async function importThemeFolder(files: readonly FolderFile[]) {
  const manifest = files.find(file => file.name === 'manifest.json');
  const css = files.find(file => file.name === 'theme.css');
  if (!manifest || !css) throw new Error('The folder needs manifest.json and theme.css.');
  if (manifest.size > maxManifestBytes || css.size > maxThemeCssBytes) throw new Error('The design system files are too large.');
  const checked = validateLocalTheme({ manifest: await readManifest(manifest), css: await css.text(), files: await readFonts(files) });
  if (!checked.ok) throw new Error(checked.error);
  return checked.value;
}

async function readManifest(file: FolderFile): Promise<unknown> {
  try { return JSON.parse(await file.text()); }
  catch { throw new Error('manifest.json is not valid JSON.'); }
}

async function readFonts(files: readonly FolderFile[]) {
  const fonts = files.filter(file => /\.woff2$/i.test(file.name));
  if (fonts.length > maxPackageFonts || fonts.some(file => file.size > maxPackageFontBytes)) throw new Error('Use up to eight WOFF2 files, at most 300 KB each.');
  const pairs = await Promise.all(fonts.map(async file => [
    fontPath(file), new Uint8Array(await file.arrayBuffer()),
  ] as const));
  if (new Set(pairs.map(([path]) => path)).size !== pairs.length) throw new Error('Every WOFF2 file needs a unique filename.');
  return Object.fromEntries(pairs);
}
function fontPath(file: FolderFile) {
  if (file.webkitRelativePath && !file.webkitRelativePath.endsWith('/fonts/' + file.name)) throw new Error('Place the WOFF2 files in the fonts folder.');
  return 'fonts/' + file.name;
}

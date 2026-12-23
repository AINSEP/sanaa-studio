import {
  checkThemePackage, effectiveTokens, maxManifestBytes, maxPackageFontBytes, maxPackageFonts, maxThemeCssBytes, resolveToken,
  type CheckedPackage, type PackageResult, type ThemePackageUpload,
} from '@jini-ai/theming';
import { fontChoices } from './fonts.js';

export const customKey = 'sanaa.design-system';
export const localThemePolicy = { allowedFontImports: [] };
const systemFamilies = ['Inter', 'system-ui', 'sans-serif', 'serif', 'monospace', 'ui-monospace', 'ui-sans-serif'];
const monoFamilies = ['JetBrains Mono Variable', 'Geist Mono Variable'];
const roles = ['--font-ui', '--font-display', '--font-mono'];

export function validateLocalTheme(input: Parameters<typeof checkThemePackage>[0]): PackageResult<CheckedPackage> {
  const result = checkThemePackage(input, localThemePolicy);
  if (!result.ok) return result;
  const theme = result.value;
  const families = new Set([...systemFamilies, ...monoFamilies, ...fontChoices.flatMap(item => item.family || []), ...theme.fonts.map(font => font.family)]);
  if (!isLocalTypography(theme.css, families)) return { ok: false, error: 'Use bundled font families or list your WOFF2 files in the manifest.' };
  return result;
}

function isLocalTypography(css: string, families: Set<string>) {
  return (['light', 'dark'] as const).every(scheme => {
    const values = effectiveTokens([css], scheme, localThemePolicy);
    return roles.every(role => {
      // A role may point at another token, so compare what it resolves to.
      const family = values.has(role) ? resolveToken(values, role) : undefined;
      return family === undefined || family.split(',').every(item => families.has(item.trim().replace(/^['"]|['"]$/g, '')));
    });
  });
}

function base64(bytes: Uint8Array) {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return btoa(chunks.join(''));
}

export function packLocalTheme(theme: CheckedPackage): ThemePackageUpload {
  return {
    manifest: {
      name: theme.name, description: theme.description, schemes: ['light', 'dark'],
      fonts: theme.fonts.map(({ data: _data, ...font }) => font), ...(theme.preview && { preview: theme.preview }),
    },
    css: theme.css,
    fonts: Object.fromEntries(theme.fonts.map(font => [font.file, base64(font.data)])),
  };
}

const serializedCap = Math.ceil((maxManifestBytes + maxThemeCssBytes + maxPackageFontBytes * maxPackageFonts * 4 / 3) * 1.1);

export function unpackLocalTheme(raw: string | null): CheckedPackage | undefined {
  if (!raw || raw.length > serializedCap) return undefined;
  try {
    const { manifest, css, fonts } = JSON.parse(raw) as ThemePackageUpload;
    const files = unpackFonts(fonts);
    if (!files) return undefined;
    const checked = validateLocalTheme({ manifest, css, files });
    return checked.ok ? checked.value : undefined;
  } catch { return undefined; }
}

function unpackFonts(fonts: ThemePackageUpload['fonts']) {
  const entries = Object.entries(fonts ?? {});
  if (entries.length > maxPackageFonts) return undefined;
  const files: Record<string, Uint8Array> = Object.create(null);
  for (const [path, data] of entries) {
    if (typeof data !== 'string' || data.length > Math.ceil(maxPackageFontBytes / 3) * 4) return undefined;
    files[path] = Uint8Array.from(atob(data), char => char.charCodeAt(0));
  }
  return files;
}

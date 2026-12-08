import { accentInk, effectiveTokens, type CheckedPackage } from '@jini-ai/theming';
import { localThemePolicy, packLocalTheme } from './custom-package.js';
import { fontChoices, uiFont } from './fonts.js';
import { resolvedScheme, type AppearancePreference } from './preference.js';

const customSheetId = 'sanaa-custom-design';

export function applyAppearance(preference: AppearancePreference, systemDark: boolean, custom?: CheckedPackage) {
  const root = document.documentElement;
  root.dataset.theme = preference.theme;
  root.dataset.colorScheme = resolvedScheme(preference.scheme, systemDark);
  const font = fontChoices.find(option => option.id === preference.font)?.family;
  setToken(root, '--font-ui', font && uiFont(font));
  setToken(root, '--font-display', font && uiFont(font));
  setToken(root, '--highlight', preference.accent);
  setToken(root, '--highlight-ink', preference.accent && accentInk(preference.accent));
  root.toggleAttribute('data-accent-override', !!preference.accent);
  placeCustomSheet(preference.theme === 'custom' ? custom : undefined);
}

function setToken(root: HTMLElement, token: string, value: string | null | undefined) {
  if (value) root.style.setProperty(token, value);
  else root.style.removeProperty(token);
}

const sheets = new WeakMap<CheckedPackage, string>();
function placeCustomSheet(custom?: CheckedPackage) {
  const existing = document.getElementById(customSheetId);
  if (!custom) { existing?.remove(); return; }
  let css = sheets.get(custom);
  if (!css) { css = customCss(custom); sheets.set(custom, css); }
  const sheet = existing ?? Object.assign(document.createElement('style'), { id: customSheetId });
  if (sheet.textContent !== css) sheet.textContent = css;
  if (!existing) document.head.appendChild(sheet);
}

function customCss(custom: CheckedPackage) {
  const fonts = packLocalTheme(custom).fonts;
  const faces = custom.fonts.map(font =>
    '@font-face{font-family:"' + font.family + '";font-style:' + font.style + ';font-weight:' + font.weight +
    ';font-display:block;src:url(data:font/woff2;base64,' + fonts?.[font.file] + ') format("woff2")}');
  const schemes = (['light', 'dark'] as const).map(scheme => {
    const tokens = [...effectiveTokens([custom.css], scheme, localThemePolicy)].map(([key, value]) => key + ':' + value).join(';');
    const root = ':root:root[data-theme="custom"][data-color-scheme="' + scheme + '"]';
    const preview = '.theme-preview[data-preview-theme="custom"][data-preview-scheme="' + scheme + '"]';
    return root + ',' + preview + '{' + tokens + '}';
  });
  return [...faces, ...schemes].join('\n');
}

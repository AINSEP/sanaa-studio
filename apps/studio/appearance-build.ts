import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { validateThemeCss } from '@jini-ai/theming';
import { themeBridgeCss } from '@jini-ai/theming/fallback';
import { defaultAdminTheme } from '@jini-ai/ui/theme';
import type { Plugin } from 'vite';
import { themeIds } from './src/themes/preference.js';

const asset = 'assets/appearance.js';
const policy = { allowedFontImports: [] };
async function bootScript() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('./src/themes/boot.ts', import.meta.url))],
    target: 'chrome130', format: 'iife', bundle: true, minify: true, write: false,
  });
  return result.outputFiles[0]!.text;
}

/**
 * The parts of an editor page that wear the default theme's dark tokens: in dark, Studio's own and the editor's frame;
 * in light too, the frame of an editor that stays dark and the menu row over it.
 */
const editorParts = ':root[data-color-scheme="dark"] .studio-shell[data-editor="true"] :is(.studio-nav, .studio-menu-row, .studio-column, .studio-toast),\n'
  + ':root[data-color-scheme="dark"] .studio-shell[data-editor="true"] .studio-editor,\n'
  + '.studio-shell[data-editor="true"] .studio-editor[data-dark],\n'
  + '.studio-shell[data-editor="true"][data-editor-dark] .studio-menu-row';

/** The default theme's dark block for `editorParts`. The highlight is inherited, so a custom accent still applies; an editor may name its own dim text. */
export function editorPageCss(css: string) {
  const dark = /^:root\[data-color-scheme="dark"\] \{([^}]*)\}/m.exec(css)?.[1];
  if (!dark) throw new Error('The default theme needs a dark block.');
  return editorParts + ' {' + dark.replace(/^\s*--highlight[\w-]*:.*$/gm, '')
    .replace(/^(\s*--muted: )(.*);$/m, '$1var(--editor-dim, $2);') + '}\n';
}

async function appearanceCss() {
  const sheets = await Promise.all(themeIds.map(async theme => {
    const css = await readFile(new URL('./src/themes/' + theme + '/theme.css', import.meta.url), 'utf8');
    const validation = validateThemeCss(css, policy);
    if (!validation.ok) throw new Error(validation.error);
    const selector = ':root[data-theme="' + theme + '"]';
    const active = css.replace(/^:root/gm, theme === 'ember' ? ':is(' + selector + ', :root[data-theme="custom"])' : selector);
    const preview = css.replace(/^:root/gm, '.theme-preview[data-preview-theme="' + theme + '"]')
      .replaceAll('data-color-scheme', 'data-preview-scheme');
    return active + preview + (theme === 'ember' ? editorPageCss(css) : '');
  }));
  return themeBridgeCss(defaultAdminTheme) + sheets.join('\n');
}

/** The same files are emitted by the build and served by the dev server, so the two cannot drift apart. */
const assets = [
  { fileName: asset, contentType: 'text/javascript', read: bootScript },
  { fileName: 'assets/theme-template.css', contentType: 'text/css',
    read: () => readFile(new URL('./src/themes/paper/theme.css', import.meta.url), 'utf8') },
  { fileName: 'assets/theme-template.json', contentType: 'application/json',
    read: async () => JSON.stringify({ name: 'My design system', schemes: ['light', 'dark'] }, null, 2) },
];

export function studioAppearance(): Plugin {
  return {
    name: 'studio-appearance',
    async generateBundle() {
      for (const { fileName, read } of assets) this.emitFile({ type: 'asset', fileName, source: await read() });
    },
    configureServer(server) {
      for (const { fileName, contentType, read } of assets) {
        server.middlewares.use('/' + fileName, (_request, response, next) => {
          void read().then(source => {
            response.setHeader('content-type', contentType);
            response.end(source);
          }, next);
        });
      }
    },
    transformIndexHtml: {
      order: 'post',
      async handler() {
        return [
          { tag: 'script', attrs: { src: '/' + asset, blocking: 'render' }, injectTo: 'head-prepend' },
          { tag: 'style', children: await appearanceCss(), injectTo: 'head' },
        ];
      },
    },
  };
}

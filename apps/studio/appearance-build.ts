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

async function appearanceCss() {
  const sheets = await Promise.all(themeIds.map(async theme => {
    const css = await readFile(new URL('./src/themes/' + theme + '/theme.css', import.meta.url), 'utf8');
    const validation = validateThemeCss(css, policy);
    if (!validation.ok) throw new Error(validation.error);
    const selector = ':root[data-theme="' + theme + '"]';
    const active = css.replace(/^:root/gm, theme === 'ember' ? ':is(' + selector + ', :root[data-theme="custom"])' : selector);
    const preview = css.replace(/^:root/gm, '.theme-preview[data-preview-theme="' + theme + '"]')
      .replaceAll('data-color-scheme', 'data-preview-scheme');
    return active + preview;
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

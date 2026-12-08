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

export function studioAppearance(): Plugin {
  return {
    name: 'studio-appearance',
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: asset, source: await bootScript() });
      this.emitFile({ type: 'asset', fileName: 'assets/theme-template.css',
        source: await readFile(new URL('./src/themes/paper/theme.css', import.meta.url), 'utf8') });
      this.emitFile({ type: 'asset', fileName: 'assets/theme-template.json',
        source: JSON.stringify({ name: 'My design system', schemes: ['light', 'dark'] }, null, 2) });
    },
    configureServer(server) {
      server.middlewares.use('/' + asset, (_request, response, next) => {
        void bootScript().then(source => {
          response.setHeader('content-type', 'text/javascript');
          response.end(source);
        }, next);
      });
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

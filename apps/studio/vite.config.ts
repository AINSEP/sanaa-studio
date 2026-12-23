import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { REMIXICON_STYLESHEET_MARKER } from '@jini-ai/ui';
import { sketchBuildAssets } from '@sanaa/canvas-sketch/build';
import { defineConfig } from 'vite';
import { fontPackages } from './src/themes/fonts.js';
import { studioAppearance } from './appearance-build.js';

export default defineConfig({
  plugins: [studioAppearance(), {
    name: 'jini-icon-font',
    transformIndexHtml: {
      order: 'post',
      handler(html, { chunk }) {
        const [stylesheet] = chunk?.viteMetadata?.importedCss ?? [];
        if (!stylesheet) return html;
        // Studio's entry CSS already serves the Jini icon font. Claim it before icons mount.
        return html.replace(/<link rel="stylesheet"[^>]*>/g, link =>
          link.includes(`/${stylesheet}"`) ? link.replace('<link ', `<link ${REMIXICON_STYLESHEET_MARKER} `) : link);
      },
    },
  }, {
    name: 'bundled-theme-font-licenses',
    async generateBundle() {
      const require = createRequire(import.meta.url);
      for (const family of fontPackages) {
        const entry = require.resolve('@fontsource-variable/' + family);
        this.emitFile({ type: 'asset', fileName: 'licenses/' + family + '-OFL.txt',
          source: await readFile(join(dirname(entry), 'LICENSE')) });
      }
    },
  }, {
    name: 'local-sketch-fonts',
    async generateBundle() {
      for await (const asset of sketchBuildAssets()) this.emitFile({ type: 'asset', ...asset });
    },
  }],
  resolve: { conditions: ['@sanaa/source', 'module', 'browser', 'development|production'] },
  build: { sourcemap: false, target: 'chrome130' },
});

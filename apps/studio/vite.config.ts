import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { REMIXICON_STYLESHEET_MARKER } from '@jini-ai/ui';
import { sketchBuildAssets } from '@sanaa/canvas-sketch/build';
import { defineConfig } from 'vite';
import { fontPackages } from './src/themes/fonts.js';
import { studioAppearance } from './appearance-build.js';

export default defineConfig({
  plugins: [studioAppearance(), {
    name: 'react-render-timings',
    apply: 'build',
    // The regular production renderer disables Profiler callbacks.
    config: () => ({ resolve: { alias: [{ find: /^react-dom\/client$/, replacement: 'react-dom/profiling' }] } }),
  }, {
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
      // The interface's themes, and Arimo, the typeface of canvas text with no chosen font.
      const packages = [...fontPackages.map(family => [family, '@fontsource-variable/' + family]), ['arimo', '@fontsource/arimo']];
      for (const [family, name] of packages) {
        this.emitFile({ type: 'asset', fileName: 'licenses/' + family + '-OFL.txt',
          source: await readFile(require.resolve(name + '/LICENSE')) });
      }
    },
  }, {
    name: 'local-sketch-fonts',
    async generateBundle() {
      for await (const asset of sketchBuildAssets()) this.emitFile({ type: 'asset', ...asset });
    },
  }],
  resolve: { conditions: ['@sanaa/source', 'module', 'browser', 'development|production'] },
  // Hex hashes let the server tell a hashed build file from a fixed name, and cache only the first for good.
  build: { sourcemap: false, target: 'chrome130', rollupOptions: { output: { hashCharacters: 'hex' } } },
});

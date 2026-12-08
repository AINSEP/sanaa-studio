import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vite';
import { fontPackages } from './src/themes/fonts.js';
import { studioAppearance } from './appearance-build.js';
const excalidrawEntry = createRequire(new URL('../../packages/canvas-sketch/package.json', import.meta.url)).resolve('@excalidraw/excalidraw');
const fonts = join(dirname(excalidrawEntry), 'fonts');
const iconStyles = createRequire(import.meta.url).resolve('@jini-ai/ui/remixicon.css');

export default defineConfig({
  plugins: [studioAppearance(), {
    name: 'jini-icon-font',
    async generateBundle() {
      // Jini loads its icon CSS by URL. Vite does not follow the woff2 reference inside that emitted CSS asset.
      this.emitFile({ type: 'asset', fileName: 'assets/remixicon.woff2', source: await readFile(join(dirname(iconStyles), 'remixicon.woff2')) });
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
      for (const path of await readdir(fonts, { recursive: true })) {
        if (!path.endsWith('.woff2') && !/license|ofl/i.test(path)) continue;
        this.emitFile({ type: 'asset', fileName: 'assets/excalidraw/fonts/' + path.split(/[/\\]/).join('/'),
          source: await readFile(join(fonts, path)) });
      }
    },
  }],
  resolve: { conditions: ['@sanaa/source', 'module', 'browser', 'development|production'] },
  build: { sourcemap: false, target: 'chrome130' },
});

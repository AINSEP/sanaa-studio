// Plain JavaScript, because a build tool loads it before any package is compiled.
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import served from './asset-root.json' with { type: 'json' };

// Left out: Liberation Sans 1.x is under the GPL, and no sketch can name it (the font list hides it, sketches hold no text).
const leftOut = 'LiberationSans-Regular.woff2';
// The library ships no licence text for any of its fonts, so this package keeps them, one `<family folder>-<licence>.txt` each.
const licences = fileURLToPath(new URL('./licenses', import.meta.url));

/** The files a host's build must emit so the sketch library loads its fonts, and ships their licences, from the host. */
export async function* sketchBuildAssets() {
  const fonts = join(dirname(createRequire(import.meta.url).resolve('@excalidraw/excalidraw')), 'fonts');
  for (const path of await readdir(fonts, { recursive: true })) {
    if (!path.endsWith('.woff2') || path.endsWith(leftOut)) continue;
    yield { fileName: served.root + 'fonts/' + path.split(/[/\\]/).join('/'), source: await readFile(join(fonts, path)) };
  }
  for (const name of await readdir(licences)) {
    const family = name.slice(0, name.lastIndexOf('-'));
    yield { fileName: served.root + 'fonts/' + family + '/' + name, source: await readFile(join(licences, name)) };
  }
}

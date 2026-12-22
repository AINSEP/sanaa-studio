// Downloads every engine the cases use into the shared cache, through Studio's own installer.
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCase } from './lib/cases.mjs';
import { engineCache, saveEngines, seedEngines } from './lib/engines.mjs';
import { closeOnSignal, studioHost } from './lib/host.mjs';
import { activateModules } from './lib/modules.mjs';

const casesDir = fileURLToPath(new URL('./cases/', import.meta.url));
const paths = process.argv.length > 2 ? process.argv.slice(2)
  : (await readdir(casesDir)).filter(name => name.endsWith('.json')).map(name => join(casesDir, name));
const engines = [...new Set((await Promise.all(paths.map(readCase))).flatMap(spec => spec.engines))];
await mkdir(engineCache, { recursive: true });
const host = studioHost({ logPath: join(engineCache, 'setup-studio.log') });
closeOnSignal(() => host.close());
try {
  const { studio, data } = await host.start(folder => seedEngines(folder, engines));
  // One at a time, saving each, so an interrupted setup keeps what it finished.
  for (const engine of engines) {
    const [module] = await activateModules(studio, [engine]);
    if (!module) continue;
    await saveEngines(data);
    process.stdout.write('Ready: ' + engine + '\n');
  }
} finally {
  await host.close();
}

import { describe } from './files.mjs';

export async function activateModules(studio, engines) {
  const catalog = new Map((await studio.modules()).map(module => [module.id, module]));
  const results = [];
  for (const id of engines) {
    if (!catalog.has(id)) continue; // Built-in features such as Canvas and Video are always mounted.
    try {
      if (!catalog.get(id).installed) await studio.call('modules.install', { id });
      results.push({ id, ready: true });
    } catch (error) {
      results.push({ id, ready: false, error: describe(error) });
    }
  }
  return results;
}

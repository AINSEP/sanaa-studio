import { setTimeout as delay } from 'node:timers/promises';
import { requireSandbox } from './engines.mjs';

const installLimit = 20 * 60_000;

async function install(studio, module) {
  if (!module.engine) return studio.call('modules.install', { id: module.id });
  let job = await studio.call('modules.engine.install', { id: module.id });
  const deadline = performance.now() + installLimit;
  while (job.state === 'running') {
    if (performance.now() > deadline) throw new Error('Installing ' + module.id + ' took too long.');
    await delay(250);
    job = await studio.call('modules.engine.job.get', { id: job.id });
  }
  if (job.state !== 'succeeded') throw new Error('Installing ' + module.id + ' ' + job.state + ': ' + job.message);
}

/** Turns on exactly the named modules. Other names are built-in features such as Canvas and Video. */
export async function activateModules(studio, engines) {
  const catalog = new Map((await studio.modules()).map(module => [module.id, module]));
  const wanted = engines.filter(id => catalog.has(id));
  if (wanted.length) requireSandbox();
  for (const id of wanted) {
    if (!catalog.get(id).installed) await install(studio, catalog.get(id));
  }
  return wanted.map(id => ({ id, ready: true }));
}

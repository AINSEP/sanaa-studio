import type { VideoDeps } from './ports.js';
import { videoRisk } from './risk.js';
import { createRunner, reconcileJobs } from './runner.js';
import { videoTools } from './tools.js';

export async function bindVideo(deps: VideoDeps) {
  await reconcileJobs(deps);
  const runner = createRunner(deps);
  return { runner, tools: videoTools(deps, runner), derived: videoRisk };
}

import { toolRisks } from '@sanaa/contracts';
import type { VideoDeps } from './ports.js';
import { createRunner, reconcileJobs } from './runner.js';
import { videoTools } from './tools.js';

export async function bindVideo(deps: VideoDeps) {
  await reconcileJobs(deps);
  const runner = createRunner(deps);
  const tools = videoTools(deps, runner);
  return { runner, tools, derived: toolRisks(tools) };
}

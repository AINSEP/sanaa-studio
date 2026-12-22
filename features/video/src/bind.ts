import { toolRisks } from '@sanaa/contracts';
import type { VideoDeps } from './ports.js';
import { reconcileJobs } from './runner.js';
import { createVideo } from './service.js';
import { videoTools } from './tools.js';

export async function bindVideo(deps: VideoDeps) {
  await reconcileJobs(deps);
  const service = createVideo(deps);
  const tools = videoTools(service);
  return { service, tools, derived: toolRisks(tools) };
}

import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// Jini's process launcher (@jini-ai/platform 0.7.31+) starts a guard from `supervisor.js` beside the importing
// module. A bundled agent.mjs has no such file, so the guard exits at once and SIGKILLs the CLI it watches.
// Until Jini exports the supervisor as an entry point, build it next to every agent bundle. It is CommonJS so
// Node loads it the same way wherever it lands, with or without a package.json beside it.
const platform = createRequire(new URL('../../packages/chat-agent/package.json', import.meta.url));
const source = join(dirname(platform.resolve('@jini-ai/platform/process')), 'process', 'supervisor.js');

/** Bundle Jini's process supervisor into `directory/supervisor.js`, beside an agent bundle there. */
export function buildSupervisor(directory) {
  return build({ entryPoints: [source], outfile: join(directory, 'supervisor.js'), bundle: true, format: 'cjs',
    platform: 'node', target: 'node22', logLevel: 'warning' });
}

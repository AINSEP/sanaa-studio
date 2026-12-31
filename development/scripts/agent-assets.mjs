import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const chatAgent = createRequire(new URL('../../packages/chat-agent/package.json', import.meta.url));

// Jini loads this module from the chat worker's own folder, so every bundled worker needs it there.
export async function buildAgentAssets(folder) {
  const runtime = dirname(chatAgent.resolve('@jini-ai/agent-runtime'));
  await build({ entryPoints: [join(runtime, 'defs/opencode/delete-plugin.js')], outfile: join(folder, 'delete-plugin.js'),
    bundle: true, format: 'esm', platform: 'node', target: 'node22', logLevel: 'warning' });
}

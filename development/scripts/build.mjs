import { build } from 'esbuild';
import { cp } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const options = { bundle: true, platform: 'node', target: 'node22', sourcemap: false, conditions: ['@sanaa/source'], logLevel: 'warning' };
// Paper's headless path uses its own geometry. Its optional DOM bridge is not part of the server payload.
const paperOptional = ['jsdom', 'canvas', 'jsdom/lib/jsdom/living/generated/utils'];
const entries = [
  ['apps/server/src/main.ts', 'apps/server/dist/server.mjs', 'esm', ['sharp', ...paperOptional]],
  ['apps/agent/src/main.ts', 'apps/agent/dist/agent.mjs', 'esm', []],
  ['apps/desktop/src/main.ts', 'apps/desktop/dist/main.mjs', 'esm', ['electron']],
  ['apps/desktop/src/preload.cts', 'apps/desktop/dist/preload.cjs', 'cjs', ['electron']],
];
for (const [entry, outfile, format, external] of entries) {
  const banner = format === 'esm' ? { js: "import { createRequire as sanaaCreateRequire } from 'node:module'; const require = sanaaCreateRequire(import.meta.url);" } : undefined;
  await build({ ...options, entryPoints: [entry], outfile, format, external, banner });
}
await cp('content/agent-plugin-overlays/ffmpeg-transcode/jini/guidance.json', 'apps/server/dist/ffmpeg-guidance.json');
const server = spawnSync('pnpm', ['--filter', '@sanaa/studio', 'exec', 'vite', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' });
process.exitCode = server.status ?? 1;

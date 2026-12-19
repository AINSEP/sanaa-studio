import './craft-launcher.mjs';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { cp } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { buildSupervisor } from '../../apps/agent/supervisor.mjs';

const options = { bundle: true, platform: 'node', target: 'node22', sourcemap: false, conditions: ['@sanaa/source'], logLevel: 'warning' };
// Paper's headless path uses its own geometry. Its optional DOM bridge is not part of the server payload.
const paperOptional = ['jsdom', 'canvas', 'jsdom/lib/jsdom/living/generated/utils'];
// Development modules load only when the server runs from source, so their code stays out of the shipped server.
const developmentModules = ['@sanaa/fixture'];
const entries = [
  ['apps/server/src/main.ts', 'apps/server/dist/server.mjs', 'esm', ['sharp', ...paperOptional, ...developmentModules]],
  ['apps/agent/src/main.ts', 'apps/agent/dist/agent.mjs', 'esm', []],
  ['apps/desktop/src/main.ts', 'apps/desktop/dist/main.mjs', 'esm', ['electron']],
  ['apps/desktop/src/preload.cts', 'apps/desktop/dist/preload.cjs', 'cjs', ['electron']],
];
for (const [entry, outfile, format, external] of entries) {
  const banner = format === 'esm' ? { js: "import { createRequire as sanaaCreateRequire } from 'node:module'; const require = sanaaCreateRequire(import.meta.url);" } : undefined;
  await build({ ...options, entryPoints: [entry], outfile, format, external, banner });
}
await buildSupervisor('apps/agent/dist');
await cp('content/agent-plugin-overlays/ffmpeg-transcode/jini/guidance.json', 'apps/server/dist/ffmpeg-guidance.json');
const serverRequire = createRequire(new URL('../../apps/server/package.json', import.meta.url));
await cp(serverRequire.resolve('@jini-ai/voice/macos/speech-helper.swift'), 'apps/server/dist/voice-speech-helper.swift');
const server = spawnSync('pnpm', ['--filter', '@sanaa/studio', 'exec', 'vite', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' });
process.exitCode = server.status ?? 1;

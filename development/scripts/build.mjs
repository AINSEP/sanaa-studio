import './craft-launcher.mjs';
import { buildAgentAssets } from './agent-assets.mjs';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { cp, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';

// The recorder stamps its records with the commit they came from. Empty outside a git checkout.
const head = spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' });
const define = { 'process.env.SANAA_BUILD_COMMIT': JSON.stringify(head.status === 0 ? head.stdout.trim() : '') };
const options = { bundle: true, platform: 'node', target: 'node22', sourcemap: false, conditions: ['@sanaa/source'], logLevel: 'warning', define };
// Paper's headless path uses its own geometry. Its optional DOM bridge is not part of the server payload.
const paperOptional = ['jsdom', 'canvas', 'jsdom/lib/jsdom/living/generated/utils'];
// Development modules load only when the server runs from source, so their code stays out of the shipped server.
const developmentModules = ['@sanaa/fixture'];
const entries = [
  ['apps/server/src/main.ts', 'apps/server/dist/server.mjs', 'esm', ['sharp', ...paperOptional, ...developmentModules]],
  ['apps/server/src/extensions/plugins/plugin-worker.ts', 'apps/server/dist/plugin-worker.mjs', 'esm', []],
  ['apps/agent/src/main.ts', 'apps/agent/dist/agent.mjs', 'esm', []],
  ['apps/desktop/src/main.ts', 'apps/desktop/dist/main.mjs', 'esm', ['electron']],
  ['apps/desktop/src/preload.cts', 'apps/desktop/dist/preload.cjs', 'cjs', ['electron']],
];
for (const [entry, outfile, format, external] of entries) {
  const banner = format === 'esm' ? { js: "import { createRequire as sanaaCreateRequire } from 'node:module'; const require = sanaaCreateRequire(import.meta.url);" } : undefined;
  await build({ ...options, entryPoints: [entry], outfile, format, external, banner });
}
await buildAgentAssets('apps/agent/dist');
await cp('content/agent-plugin-overlays/ffmpeg-transcode/jini/guidance.json', 'apps/server/dist/ffmpeg-guidance.json');
await cp('content/agent-plugins', 'apps/server/dist/agent-plugins', { recursive: true });
const serverRequire = createRequire(new URL('../../apps/server/package.json', import.meta.url));
await cp(serverRequire.resolve('@jini-ai/voice/macos/speech-helper.swift'), 'apps/server/dist/voice-speech-helper.swift');
// The built server outlines text that has no chosen font from its own copy of the default typeface.
const arimo = createRequire(new URL('../../packages/font-engines/package.json', import.meta.url)).resolve('@fontsource/arimo/package.json');
const arimoFiles = JSON.parse(await readFile(new URL('../../packages/font-engines/src/default-text-files.json', import.meta.url), 'utf8'));
for (const name of arimoFiles) await cp(join(dirname(arimo), 'files', name), join('apps/server/dist/fonts', name));
await cp(join(dirname(arimo), 'LICENSE'), 'apps/server/dist/fonts/arimo-OFL.txt');
const server = spawnSync('pnpm', ['--filter', '@sanaa/studio', 'exec', 'vite', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' });
process.exitCode = server.status ?? 1;

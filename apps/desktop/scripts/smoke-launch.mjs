// Starts the packaged desktop app the way a user does, checks that Studio renders and its local server answers,
// then quits it. Unit tests cannot show a desktop app that fails to start.
// Usage: node apps/desktop/scripts/smoke-launch.mjs   (after electron-builder --dir)
import { ProgramFailure, runProgram } from '@jini-ai/platform/process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const release = fileURLToPath(new URL('../release/', import.meta.url));
const port = '9333';
// One deadline for opening and rendering; quitting gets 15 s more.
const startMs = 60_000;
const deadline = Date.now() + startMs;

const data = await mkdtemp(join(tmpdir(), 'sanaa-smoke-'));
const stop = new AbortController();
const running = runProgram({
  command: await packagedApp(), args: process.platform === 'linux' ? ['--no-sandbox'] : [],
  env: { ...process.env, SANAA_DATA_DIR: data, SANAA_AUTOMATION_PORT: port },
  signal: stop.signal, timeout: startMs + 15_000, label: 'Sanaa Studio', maxStdout: 16 * 1024 * 1024,
  output: text => process.stdout.write(text), refuses: () => false,
  messages: { timeout: 'The app did not quit.', overflow: 'The app printed too much.', refused: 'The app refused to start.' },
});
try {
  // The app only closes by itself this early when it failed, so whichever ends first decides.
  await Promise.race([useStudio(), running.then(() => { throw new Error('The app closed before Studio opened.'); })]);
  await running;
  console.log('The app quit cleanly.');
} catch (error) {
  if (error instanceof ProgramFailure) console.error(error.stderr);
  throw error;
} finally {
  stop.abort(new Error('The launch check ended.'));
  await running.catch(() => undefined);
  await rm(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

async function useStudio() {
  const page = await studioPage();
  console.log('Studio opened:', JSON.stringify(await checkStudio(page.webSocketDebuggerUrl)));
  const { webSocketDebuggerUrl } = await devtools('/json/version');
  await command(webSocketDebuggerUrl, 'Browser.close', {});
}

async function packagedApp() {
  const names = {
    darwin: ['mac-arm64', 'mac'].map(folder => join(folder, 'Sanaa Studio.app', 'Contents', 'MacOS', 'Sanaa Studio')),
    win32: [join('win-unpacked', 'Sanaa Studio.exe')],
    linux: [join('linux-unpacked', 'sanaa-studio-desktop')],
  };
  for (const name of names[process.platform] ?? []) {
    const path = join(release, name);
    if (await access(path).then(() => true, () => false)) return path;
  }
  throw new Error('No packaged app for ' + process.platform + '. Run electron-builder --dir first.');
}

async function devtools(path) {
  const response = await fetch('http://127.0.0.1:' + port + path);
  return response.json();
}

async function studioPage() {
  for (; Date.now() < deadline; await wait(500)) {
    const pages = await devtools('/json/list').catch(() => []);
    const page = pages.find(({ type, url }) => type === 'page' && url.startsWith('sanaa://studio/'));
    if (page) return page;
  }
  throw new Error('Studio did not open a window in ' + startMs / 1000 + ' s.');
}

async function checkStudio(url) {
  const expression = `(async () => ({
    edition: globalThis.sanaa?.edition,
    rendered: (document.getElementById('root')?.childElementCount ?? 0) > 0,
    health: await fetch('/api/health').then(response => response.status, String),
    catalog: await fetch('/api/tools/catalog').then(response => response.status, String),
  }))()`;
  let seen;
  for (; Date.now() < deadline; await wait(500)) {
    const reply = await command(url, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    seen = reply.result?.result?.value;
    if (seen?.edition === 'desktop' && seen.rendered && seen.health === 200 && seen.catalog === 200) return seen;
  }
  throw new Error('Studio opened but is not working: ' + JSON.stringify(seen));
}

function command(url, method, params) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method, params }));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id !== 1) return;
      socket.close();
      resolve(message);
    };
    socket.onerror = () => reject(new Error('Lost the connection to the app during ' + method));
    // Browser.close may drop the connection before its reply arrives.
    socket.onclose = () => resolve({});
  });
}

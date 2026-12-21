import { app, BrowserWindow, dialog, protocol, type WebContents } from 'electron';
import { installFatalExceptionHandlers } from '@jini-ai/desktop-host';
import { createAppWindow } from '@jini-ai/desktop-host/electron/windows';
import { mintToolErrorId } from '@jini-ai/core/errors/error-id';
import { routeQuitSignals } from '@jini-ai/desktop-host/shutdown';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { createErrorReporter } from '@jini-ai/core/errors/reporter';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import jiniCore from '@jini-ai/core/package.json' with { type: 'json' };
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { automationSwitches } from './automation.js';
import { quitThroughServer } from './lifecycle.js';
import { createStudioProtocol, studioOrigin, studioUrl } from './proxy.js';
import { spawnServer } from './server-child.js';

const log = ({ message }: { message: string }) => process.stderr.write(message + '\n');
const logger = { error: log, warn: log, info: log };
const observability = createNoopObservabilityPort({});
const reporter = createErrorReporter({ logger: { error: () => undefined, warn: () => undefined }, observability,
  versions: { app: '0.1.0', jini: jiniCore.version }, catalog: createErrorCatalog({ sentences: [], scopes: [] }),
  ids: { newId: () => mintToolErrorId({ randomHex: ({ bytes }) => randomBytes(bytes).toString('hex') }) },
  clock: { nowMs: () => Date.now() },
});

installFatalExceptionHandlers({ logger, bindFatalEvents: ({ uncaught, rejected }) => {
  process.on('uncaughtException', uncaught);
  process.on('unhandledRejection', rejected);
  return () => { process.off('uncaughtException', uncaught); process.off('unhandledRejection', rejected); };
} }, { reporter, exit: ({ code }) => app.exit(code) });

const environment = z.object({ PATH: z.string().default(''), SANAA_AUTOMATION_PORT: z.string().optional(),
  SANAA_DATA_DIR: z.string().min(1).optional() }).parse(process.env);
if (environment.SANAA_DATA_DIR) {
  const profile = resolve(environment.SANAA_DATA_DIR, 'desktop-profile');
  mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
}
const studioProtocol = createStudioProtocol({
  registerSchemesAsPrivileged: ({ schemes }) => protocol.registerSchemesAsPrivileged(schemes),
  handle: ({ scheme, handler }) => protocol.handle(scheme, request => handler({ request })),
});
studioProtocol.registerPrivileges();
for (const [key, value] of automationSwitches({ args: process.argv, customPort: environment.SANAA_AUTOMATION_PORT })) {
  if (!app.commandLine.hasSwitch(key)) app.commandLine.appendSwitch(key, value);
}

let stopping = false;
let child: ReturnType<typeof spawnServer> | undefined;
function paths() {
  const relative = (entry: string) => fileURLToPath(new URL(entry, import.meta.url));
  if (app.isPackaged) return { entry: join(process.resourcesPath, 'payload', 'server.mjs'), studio: join(process.resourcesPath, 'payload', 'studio'), agent: join(process.resourcesPath, 'payload', 'agent.mjs') };
  return { entry: relative('../../server/dist/server.mjs'), studio: relative('../../studio/dist'), agent: relative('../../agent/dist/agent.mjs') };
}

async function boot() {
  routeQuitSignals({ processLike: { on: ({ signal, listener }) => process.on(signal, listener) },
    quit: () => app.quit(), forceExit: () => app.exit(1), deadlineMs: 10_000 });
  const homeBin = join(homedir(), '.local', 'bin');
  child = spawnServer({ ...paths(), exec: process.execPath, data: environment.SANAA_DATA_DIR ?? app.getPath('userData'),
    path: [environment.PATH, homeBin].filter(Boolean).join(delimiter) });
  const { address, cookie } = await child.ready;
  child.child.once('exit', () => {
    if (!stopping) { dialog.showErrorBox('Sanaa Studio', 'The local server stopped. Reopen Studio to restart it.'); app.quit(); }
  });
  studioProtocol.install({ address, cookie, report: error => {
    reporter.record({ error, operation: 'desktop.protocol', step: 'Load Studio resource' });
  } });
  createAppWindow({
    url: studioOrigin + '/library', title: 'Sanaa Studio', preloadPath: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
    ports: { createBrowserWindow: options => new BrowserWindow(options), installNavigationPolicy: ({ contents }) => guard(contents) },
  }, { reporter, isShuttingDown: () => stopping, recover: ({ errorId, retry }) => {
    void dialog.showMessageBox({ type: 'error', message: 'Studio could not show its window.', detail: errorId, buttons: ['Retry', 'Quit'] })
      .then(({ response }) => { if (response === 0) retry(); else app.quit(); });
  } });
}
function guard(contents: WebContents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => { if (!studioUrl(url)) event.preventDefault(); });
  contents.on('will-attach-webview', event => event.preventDefault());
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  void app.whenReady().then(boot).catch(error => {
    const { errorId } = reporter.record({ error, step: 'Open Studio', operation: 'desktop.start' });
    dialog.showErrorBox('Sanaa Studio', 'Studio could not open. Check the local server and restart. ' + errorId);
    app.quit();
  });
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', event => quitThroughServer({ event, server: child, stopping,
  beginStop: () => { stopping = true; }, quit: () => app.quit() }));

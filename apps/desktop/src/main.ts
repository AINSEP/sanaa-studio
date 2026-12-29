import { localTracePath, openLocalTrace } from '@sanaa/trace-sqlite';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { installFatalExceptionHandlers } from '@jini-ai/desktop-host';
import { createAppWindow } from '@jini-ai/desktop-host/electron/windows';
import { routeQuitSignals } from '@jini-ai/desktop-host/shutdown';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { automationSwitches } from './automation.js';
import { registerStudioUpdateBridge } from './update-bridge.js';
import { studioUpdates } from './updates.js';
import { guardEditorLeave } from './leave-window.js';
import { quitThroughServer } from './lifecycle.js';
import { createDesktopReporter } from './reporter.js';
import { createStudioProtocol, studioOrigin } from './proxy.js';
import { serverExecutable, spawnServer } from './server-child.js';
import { claimStudio } from './single-instance.js';
import { guardWindow } from './window-guard.js';

const environment = z.object({ PATH: z.string().default(''), SANAA_AUTOMATION_PORT: z.string().optional(),
  SANAA_DATA_DIR: z.string().min(1).optional() }).parse(process.env);
if (environment.SANAA_DATA_DIR) {
  const profile = resolve(environment.SANAA_DATA_DIR, 'desktop-profile');
  mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
}
const ownsStudio = claimStudio(app, () => BrowserWindow.getAllWindows()[0]);
const data = environment.SANAA_DATA_DIR ?? app.getPath('userData');
const trace = ownsStudio ? openLocalTrace({ path: localTracePath(resolve(data)), appVersion: app.getVersion(), role: 'desktop-main' }) : undefined;
let traceClosed = !trace;
let traceClosing: Promise<void> | undefined;
const { logger, reporter } = createDesktopReporter({ logPath: join(app.getPath('logs'), 'main.log'), version: app.getVersion(), observability: trace?.observability });

installFatalExceptionHandlers({ logger, bindFatalEvents: ({ uncaught, rejected }) => {
  process.on('uncaughtException', uncaught);
  const reject = (error: unknown) => { trace?.reportFatal(error, 'unhandledRejection'); rejected(error); };
  process.on('unhandledRejection', reject);
  return () => { process.off('uncaughtException', uncaught); process.off('unhandledRejection', reject); };
} }, { reporter, exit: ({ code }) => app.exit(code) });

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
let leave: ReturnType<typeof guardEditorLeave> | undefined;
let restartApproved = false;
const updates = studioUpdates({ logger, reporter, quitIdle: () => !stopping && !forced, restart: () => leave?.update() });
let forced = false;
function paths() {
  const relative = (entry: string) => fileURLToPath(new URL(entry, import.meta.url));
  if (app.isPackaged) return { entry: join(process.resourcesPath, 'payload', 'server.mjs'), studio: join(process.resourcesPath, 'payload', 'studio'), agent: join(process.resourcesPath, 'payload', 'agent.mjs') };
  return { entry: relative('../../server/dist/server.mjs'), studio: relative('../../studio/dist'), agent: relative('../../agent/dist/agent.mjs') };
}

async function boot() {
  routeQuitSignals({ processLike: { on: ({ signal, listener }) => process.on(signal, listener) },
    quit: forceQuit, forceExit: () => app.exit(1), deadlineMs: 10_000 });
  const homeBin = join(homedir(), '.local', 'bin');
  const exec = serverExecutable({ packaged: app.isPackaged, resources: process.resourcesPath, execPath: process.execPath });
  child = spawnServer({ ...paths(), exec, data,
    path: [environment.PATH, homeBin].filter(Boolean).join(delimiter) }, { handle: updates.tool, reporter });
  const { address, cookie } = await child.ready;
  if (stopping || forced) return;
  child.child.once('exit', (code, signal) => {
    if (!stopping && !forced) reportServerStop(code, signal);
  });
  studioProtocol.install({ address, cookie, report: error => {
    reporter.record({ error, operation: 'desktop.protocol', step: 'Load Studio resource' });
  } });
  registerStudioUpdateBridge({ app, ipcMain, window: () => BrowserWindow.getAllWindows()[0], restart: updates.restart });
  openStudioWindow();
  updates.start();
}

/** Recorded before the dialog: showErrorBox blocks this process, so nothing after it runs until someone answers. */
function reportServerStop(code: number | null, signal: NodeJS.Signals | null) {
  const error = new Error('The local server stopped with exit code ' + code + ' and signal ' + signal + '.');
  const { errorId } = reporter.record({ error, operation: 'desktop.server', step: 'Run local server' });
  dialog.showErrorBox('Sanaa Studio', 'The local server stopped. Reopen Studio to restart it. ' + errorId);
  app.quit();
}

function openStudioWindow() {
  const window = createAppWindow({
    url: studioOrigin + '/library', title: 'Sanaa Studio', preloadPath: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
    ports: { createBrowserWindow: options => new BrowserWindow(options), installNavigationPolicy: ({ contents }) => guardWindow(contents, openExternal) },
  }, { reporter, isShuttingDown: () => stopping, recover: ({ errorId, retry }) => {
    void dialog.showMessageBox({ type: 'error', message: 'Studio could not show its window.', detail: errorId, buttons: ['Retry', 'Quit'] })
      .then(({ response }) => { if (response === 0) retry(); else app.quit(); });
  } });
  leave = guardEditorLeave(window, (parent, options) => dialog.showMessageBox(parent, options), {
    update: () => { restartApproved = true; },
    report: error => { reporter.record({ error, operation: 'desktop.leave', step: 'Leave Studio' }); },
  });
  window.once('closed', () => { leave = undefined; });
}

function forceQuit() {
  forced = true;
  const windows = BrowserWindow.getAllWindows();
  if (!windows.length) return app.quit();
  for (const window of windows) window.destroy();
}
function openExternal(url: string) {
  void shell.openExternal(url).catch(error => {
    reporter.record({ error, operation: 'desktop.open-external', step: 'Open a link in the browser' });
  });
}

if (ownsStudio) {
  void app.whenReady().then(boot).catch(error => {
    const { errorId } = reporter.record({ error, step: 'Open Studio', operation: 'desktop.start' });
    dialog.showErrorBox('Sanaa Studio', 'Studio could not open. Check the local server and restart. ' + errorId);
    app.quit();
  });
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', event => {
  if (!forced && leave && BrowserWindow.getAllWindows().length) {
    event.preventDefault();
    leave.close();
    return;
  }
  if (quitThroughServer({ event, server: child, stopping, beginStop: () => { stopping = true; }, quit: () => app.quit() })) return;
  if (!traceClosed) {
    event.preventDefault();
    traceClosing ??= trace!.close().catch(() => undefined).then(() => {
      traceClosed = true;
      app.quit();
    });
    return;
  }
  if (restartApproved && !forced && updates.finalQuit()) event.preventDefault();
});
app.on('will-quit', updates.willQuit);

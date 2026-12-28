import { app, BrowserWindow, dialog, net } from 'electron';
import { createAutoUpdateController } from '@jini-ai/desktop-host/shell/auto-update-controller';
import { createDesktopUpdater, createElectronUpdaterAdapter, createUpdateCheckNow, explainOthersOpen, promptUpdateReady,
  showNativeNotice, updaterSkipReason } from '@jini-ai/desktop-host/electron/updates';
import type { DesktopUpdateRequest } from '@sanaa/contracts';
import { join } from 'node:path';
import { checkDesktopFeed } from './desktop-feed.js';
import { updatePreference } from './update-preference.js';
import type { createDesktopReporter } from './reporter.js';
import english from './en.json' with { type: 'json' };

type Services = ReturnType<typeof createDesktopReporter> & { quitIdle(): boolean; restart(): void };
const windows = BrowserWindow;

export function studioUpdates(services: Services) {
  const { reporter, logger } = services;
  const preference = updatePreference(app.getPath('userData'));
  const skipReason = updateSkipReason;
  const log = ({ message }: { message: string }) => logger.info({ message });
  const updater = createDesktopUpdater({ ports: {
    automaticUpdates: preference.read, saveAutomaticUpdates: preference.save, skipReason,
    quitIdle: services.quitIdle, loadNativeUpdater: loadUpdater,
    createController: ({ updater, promptUpdateReady }) => {
      const controller = createAutoUpdateController({ updater, promptUpdateReady,
        platform: process.platform, pid: process.pid, presenceDir: join(app.getPath('userData'), 'update-presence'),
        now: Date.now, quit: services.restart, log, explainOthersOpen: showOthersOpen,
      });
      // An ordinary exit must never start a native install. The restart path calls quitAndInstall explicitly.
      updater.autoInstallOnAppQuit = false;
      return controller;
    },
    promptUpdateReady: ({ version }) => promptUpdateReady({ dialog, windows, version, automaticUpdates: preference.read,
      copy: { message: english['A Studio update is ready.'], detail: () => english['Restart Studio when you are ready to install it.'],
        restartLabel: english['Restart to update'], laterLabel: english.Later } }),
    reporter: { skipped: ({ reason }) => log({ message: reason }), startFailed: ({ error }) => {
      reporter.record({ error, operation: 'desktop.update.start', step: 'Start desktop updates' });
    } },
  } });
  const check = createUpdateCheckNow({
    isPackaged: app.isPackaged, currentVersion: () => app.getVersion(), skipReason, automaticUpdates: preference.read,
    readyVersion: updater.readyVersion, loadUpdater: updater.loadUpdaterForCheck, showReadyPrompt: async () => undefined,
    notify: notice => showNativeNotice({ dialog, windows, notice, okLabel: english.OK }, { reporter }),
    copy: { notice: () => null, checkFailedDetails: () => '', downloadFailed: () => ({
      type: 'error', message: english['Studio could not download the update.'], detail: '',
    }) }, log, reporter,
    describeErrorForLog: () => 'The update request failed.', describeErrorMessage: () => english['Studio could not check for updates.'],
  });
  return {
    start: updater.startInBackground, willQuit: updater.willQuit, finalQuit: updater.finalQuitHeldForUpdate,
    restart: () => updater.state.controller?.requestRestart(),
    async tool(request: DesktopUpdateRequest) {
      if (request.action === 'check') return check.checkNow();
      if (request.action === 'set') updater.setAutomaticUpdates({ enabled: request.automaticUpdates });
      return { automaticUpdates: preference.read(), ready: updater.readyVersion() !== null };
    },
  };
}

async function loadUpdater() {
  const { default: { autoUpdater } } = await import('electron-updater');
  // Jini records updater events through Studio's redacting reporter.
  autoUpdater.logger = null;
  autoUpdater.autoInstallOnAppQuit = false;
  const checkForUpdates = checkDesktopFeed({ updater: autoUpdater, platform: process.platform, arch: process.arch,
    fetcher: (input, init) => net.fetch(input instanceof URL ? input.href : input, init) });
  return Object.assign(createElectronUpdaterAdapter({ updater: autoUpdater }), { checkForUpdates });
}

function updateSkipReason() {
  const disabledByEnv = process.platform === 'linux' && !process.env.APPIMAGE;
  return updaterSkipReason({ supportedPlatforms: ['darwin', 'win32', 'linux'],
    environment: { platform: process.platform, isPackaged: app.isPackaged, windowsStore: Boolean(process.windowsStore),
      disabledByEnv, selftest: false },
    reasons: { notPackaged: english['Updates are available in installed copies of Studio.'],
      unsupportedPlatform: () => english['Updates are unavailable on this platform.'],
      disabled: english['Updates on Linux require the Studio AppImage.'],
      windowsStore: english['This copy of Studio updates through the Microsoft Store.'], selftest: '' },
  });
}

function showOthersOpen({ count }: { count: number }) {
  explainOthersOpen({ dialog, count, copy: { message: english['Close the other copies of Studio first.'], detail: () => '' } });
}

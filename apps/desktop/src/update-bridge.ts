import type { App, BrowserWindow, IpcMain } from 'electron';
import { registerAppVersionBridge } from '@jini-ai/desktop-host/electron';
import { desktopRestartChannel, desktopVersionChannel } from '@sanaa/contracts';
import { isStudioReply } from './leave-window.js';

export function registerStudioUpdateBridge({ app, ipcMain, window, restart }: {
  app: App; ipcMain: IpcMain; window(): BrowserWindow | undefined; restart(): void;
}) {
  const studioOnly = (channel: string, work: () => unknown) => ipcMain.handle(channel, event => {
    const contents = window()?.webContents;
    if (!contents || !isStudioReply(event, contents)) return;
    return work();
  });
  registerAppVersionBridge({ ipcMain: { handle: (channel, work) => studioOnly(channel, () => {
    const contents = window()?.webContents;
    return contents && work({ sender: contents, senderFrame: contents.mainFrame });
  }) }, app, channel: desktopVersionChannel, repoRoot: '', devSuffix: '-dev',
    describeTag: async () => '', versionFromTag: () => null });
  studioOnly(desktopRestartChannel, restart);
}

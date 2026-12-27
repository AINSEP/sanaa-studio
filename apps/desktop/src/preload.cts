import electron = require('electron');
import preload = require('@jini-ai/desktop-host/electron/preload');
import type { DesktopLeaveBridge } from '@sanaa/contracts';

// The fixed channel is also named in the Studio desktop contract.
const channel = 'sanaa:leave';
const subscribe = preload.createPreloadSubscriber({ ipcRenderer: {
  on: ({ channel, handler }) => electron.ipcRenderer.on(channel, handler),
  removeListener: ({ channel, handler }) => electron.ipcRenderer.removeListener(channel, handler),
} });
let subscribed = false;
const onLeaveRequest: DesktopLeaveBridge['onLeaveRequest'] = handle => {
  if (subscribed) return;
  subscribed = true;
  subscribe<{ id?: unknown; request?: unknown }>({ channel, listener: ({ id, request }) => {
    if (typeof id !== 'string' || (request !== 'inspect' && request !== 'save')) return;
    void handle(request).then(value => electron.ipcRenderer.send(channel, { id, value }), () => undefined);
  } });
};

if (process.isMainFrame) electron.contextBridge.exposeInMainWorld('sanaa', Object.freeze({
  getAppVersion: () => electron.ipcRenderer.invoke('sanaa:app-version'),
  restartForUpdate: () => electron.ipcRenderer.invoke('sanaa:restart-for-update'),
  edition: 'desktop', protocolVersion: 1, onLeaveRequest,
}));

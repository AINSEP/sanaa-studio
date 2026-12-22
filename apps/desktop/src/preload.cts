import electron = require('electron');
electron.contextBridge.exposeInMainWorld('sanaa', Object.freeze({ edition: 'desktop', protocolVersion: 1 }));

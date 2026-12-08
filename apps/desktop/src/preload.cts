import { contextBridge } from 'electron';
contextBridge.exposeInMainWorld('sanaa', Object.freeze({ edition: 'desktop', protocolVersion: 1 }));

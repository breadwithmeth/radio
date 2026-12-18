import { contextBridge, ipcRenderer } from 'electron';

const api = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (c: { serverUrl: string; token: string }) => ipcRenderer.invoke('config:save', c),
  ready: () => ipcRenderer.send('ui:ready'),
  ended: (id: string, playedMs: number, completed: boolean, failed = false) => ipcRenderer.send('player:ended', { id, playedMs, completed, failed }),
  announceEnded: (a: { trackId: string; startedAt: string; playedMs: number; completed: boolean }) => ipcRenderer.send('announce:ended', a),
  quit: () => ipcRenderer.send('app:quit'),
  on: (channel: string, cb: (payload: any) => void) => {
    const allowed = ['ui:status', 'player:play', 'player:stop', 'player:skip', 'player:pause', 'player:resume', 'player:volume', 'player:announce'];
    if (allowed.includes(channel)) ipcRenderer.on(channel, (_e, p) => cb(p));
  },
};

contextBridge.exposeInMainWorld('radio', api);
export type RadioApi = typeof api;

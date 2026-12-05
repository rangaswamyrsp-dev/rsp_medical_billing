// RSP MediBill Preload Script
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  isElectron: true,
  appVersion: process.env.npm_package_version || '1.0.0',

  // Persistent authenticated session via safeStorage
  saveSession: (data) => ipcRenderer.invoke('auth-save-session', data),
  getSession: () => ipcRenderer.invoke('auth-get-session'),
  clearSession: () => ipcRenderer.invoke('auth-clear-session'),

  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  maximizeWindow: () => ipcRenderer.send('window-maximize'),
  closeWindow: () => ipcRenderer.send('window-close'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  onMaximizeChange: (cb) => {
    ipcRenderer.on('window-maximize-changed', (_e, isMax) => cb(isMax));
  },
  openExternal: (url) => ipcRenderer.send('open-external', url),
  openLogFolder: () => ipcRenderer.send('open-log-folder'),
  print: () => ipcRenderer.send('window-print'),
  reload: () => ipcRenderer.send('window-reload'),
  toggleDevTools: () => ipcRenderer.send('window-devtools'),
  exit: () => ipcRenderer.send('window-exit'),
  retryStartup: () => ipcRenderer.send('retry-startup'),

  liveOrder: {
    open: (bounds) => ipcRenderer.invoke('live-order-open', bounds),
    setBounds: (bounds) => ipcRenderer.invoke('live-order-set-bounds', bounds),
    hide: () => ipcRenderer.invoke('live-order-hide'),
    goBack: () => ipcRenderer.invoke('live-order-go-back'),
    goForward: () => ipcRenderer.invoke('live-order-go-forward'),
    reload: () => ipcRenderer.invoke('live-order-reload'),
    getState: () => ipcRenderer.invoke('live-order-get-state'),
    onStateChange: (cb) => {
      const listener = (_e, state) => cb(state);
      ipcRenderer.on('live-order-state', listener);
      return () => ipcRenderer.removeListener('live-order-state', listener);
    },
  },
});

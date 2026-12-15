// Preload (sandboxed, context-isolated): exposes a minimal, read-mostly bridge. No Node APIs leak.
const { contextBridge, ipcRenderer } = require('electron');
const uiToken = ipcRenderer.sendSync('pm:get-ui-token');
contextBridge.exposeInMainWorld('pm', {
  desktop: true,
  uiToken,
  platform: process.platform,
  openDataDir: () => ipcRenderer.invoke('pm:open-data-dir'),
  downloadUpdate: () => ipcRenderer.invoke('pm:update-download'),
  cancelUpdate: () => ipcRenderer.invoke('pm:update-cancel'),
  revealUpdate: () => ipcRenderer.invoke('pm:update-reveal'),
  installUpdate: () => ipcRenderer.invoke('pm:update-install'),
  updateStatus: () => ipcRenderer.invoke('pm:update-status'),
  setAutoUpdate: value => ipcRenderer.invoke('pm:update-auto', value === true),
  updateReport: () => ipcRenderer.invoke('pm:update-report'),
  rollbackInfo: () => ipcRenderer.invoke('pm:update-rollback-info'),
  rollbackUpdate: () => ipcRenderer.invoke('pm:update-rollback'),
  checkUpdate: () => ipcRenderer.invoke('pm:update-check'),
  openUpdateRelease: () => ipcRenderer.invoke('pm:update-open'),
  appInfo: () => ipcRenderer.invoke('pm:app-info'),
  getZoom: () => ipcRenderer.invoke('pm:ui-zoom-get'),
  setZoom: value => ipcRenderer.invoke('pm:ui-zoom-set', value),
  copyDeviceCode: () => ipcRenderer.invoke('pm:copy-device-code'),
  onEvent: cb => { const h = (_e, ev) => cb(ev); ipcRenderer.on('pm:event', h); return () => ipcRenderer.off('pm:event', h); },
});

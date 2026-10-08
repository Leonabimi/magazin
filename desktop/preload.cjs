// preload.cjs — the only bridge between the desktop shell and the web app.
// The page learns it is running in the desktop app (src/platform.ts) and
// nothing else: no Node, no file system.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('magazinDesktop', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('magazin:version'),
})

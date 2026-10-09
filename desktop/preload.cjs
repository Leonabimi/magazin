// preload.cjs — the only bridge between the desktop shell and the web app.
// The page learns it is running in the desktop app (src/platform.ts) and can
// bring the window forward or set the icon badge, nothing else: no Node, no
// file system.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('magazinDesktop', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('magazin:version'),
  focus: () => ipcRenderer.send('magazin:focus'),
  setBadge: (count) => ipcRenderer.send('magazin:badge', Math.max(0, Math.floor(Number(count) || 0))),
})
